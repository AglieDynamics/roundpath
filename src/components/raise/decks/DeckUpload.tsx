"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { beginDeckUploadAction, finishDeckUploadAction } from "@/app/(app)/w/[slug]/raise/decks/actions";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import { countPdfPages } from "@/components/viewer/pdfjs";
import { fileSize, integer, percent } from "@/lib/format";
import { DECK_LABEL_MAX, labelFromFilename, looksLikePdf } from "@/lib/raise/decks-rules";
import { UPLOAD_RULES } from "@/lib/upload-rules";
import s from "./decks.module.css";

const RULE = UPLOAD_RULES.deck;

export function UploadDeckButton({ slug, disabled, first }: { slug: string; disabled: boolean; first: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={disabled}>
        {first ? "Upload your deck" : "Upload new version"}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={first ? "Upload your deck" : "Upload a new version"}>
        <UploadDeckForm slug={slug} onDone={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

type Picked =
  | { status: "reading"; file: File }
  | { status: "ready"; file: File; pageCount: number }
  | { status: "invalid"; file: File; error: string };

type Phase = { step: "idle" } | { step: "uploading"; progress: number } | { step: "verifying" };

class UploadFailed extends Error {}

/** PUTs the file to the presigned URL, reporting real upload progress (0..1). */
function putWithProgress(url: string, file: File, onProgress: (ratio: number) => void, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", "application/pdf");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new UploadFailed(`Storage answered ${xhr.status}`));
    xhr.onerror = () => reject(new UploadFailed("Network error"));
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
    signal.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(file);
  });
}

function readError(error: unknown): string {
  if (error instanceof Error && error.name === "PasswordException") {
    return "This PDF is password protected. Export it without a password, then upload it.";
  }
  return "This file couldn’t be read as a PDF. Export it again and upload the new file.";
}

function UploadDeckForm({ slug, onDone }: { slug: string; onDone: () => void }) {
  const [picked, setPicked] = useState<Picked | null>(null);
  const [label, setLabel] = useState("");
  const [labelTouched, setLabelTouched] = useState(false);
  const [phase, setPhase] = useState<Phase>({ step: "idle" });
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const pickId = useRef(0);
  const abort = useRef<AbortController | null>(null);

  // Closing the dialog cancels an upload in flight.
  useEffect(() => () => abort.current?.abort(), []);

  const choose = (file: File | undefined) => {
    setError(null);
    setFieldErrors({});
    if (!file) {
      setPicked(null);
      return;
    }
    if (!labelTouched) setLabel(labelFromFilename(file.name));
    if (!looksLikePdf(file)) {
      setPicked({ status: "invalid", file, error: `Use a ${RULE.label}.` });
      return;
    }
    if (file.size > RULE.maxBytes) {
      setPicked({ status: "invalid", file, error: `That file is too large. Use a ${RULE.label}.` });
      return;
    }

    const id = ++pickId.current;
    setPicked({ status: "reading", file });
    countPdfPages(file).then(
      (pageCount) => {
        if (id === pickId.current) setPicked({ status: "ready", file, pageCount });
      },
      (readFailure: unknown) => {
        if (id === pickId.current) setPicked({ status: "invalid", file, error: readError(readFailure) });
      },
    );
  };

  const busy = pending || phase.step !== "idle";

  return (
    <form
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        if (picked?.status !== "ready") {
          setFieldErrors({ file: picked?.status === "invalid" ? picked.error : "Choose a PDF" });
          return;
        }
        const { file, pageCount } = picked;
        start(async () => {
          setError(null);
          setFieldErrors({});
          const begun = await beginDeckUploadAction(slug, {
            filename: file.name,
            contentType: "application/pdf",
            sizeBytes: file.size,
          });
          if (!begun.ok) {
            setError(begun.error);
            return;
          }

          const controller = new AbortController();
          abort.current = controller;
          setPhase({ step: "uploading", progress: 0 });
          try {
            await putWithProgress(begun.data.uploadUrl, file, (progress) => setPhase({ step: "uploading", progress }), controller.signal);
          } catch (uploadError) {
            setPhase({ step: "idle" });
            if (!(uploadError instanceof DOMException && uploadError.name === "AbortError")) {
              setError("The upload didn’t finish. Check your connection and try again.");
            }
            return;
          } finally {
            abort.current = null;
          }

          setPhase({ step: "verifying" });
          const finished = await finishDeckUploadAction(slug, { fileId: begun.data.fileId, label, pageCount });
          setPhase({ step: "idle" });
          if (!finished.ok) {
            setError(finished.error);
            setFieldErrors(finished.fieldErrors ?? {});
            return;
          }
          onDone();
        });
      }}
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      <TextField
        label="Deck file"
        name="file"
        type="file"
        accept="application/pdf,.pdf"
        hint={RULE.label}
        disabled={busy}
        error={fieldErrors.file ?? (picked?.status === "invalid" ? picked.error : undefined)}
        onChange={(e) => choose(e.currentTarget.files?.[0])}
      />
      {picked && picked.status !== "invalid" ? (
        <p className={`${s.fileSummary} num`} role="status">
          {picked.status === "reading"
            ? "Reading pages…"
            : `${integer(picked.pageCount)} ${picked.pageCount === 1 ? "page" : "pages"} · ${fileSize(picked.file.size)}`}
        </p>
      ) : null}
      <TextField
        label="Label"
        name="label"
        value={label}
        maxLength={DECK_LABEL_MAX}
        required
        disabled={busy}
        hint="Only your team sees this, e.g. “Seed deck, December”."
        error={fieldErrors.label}
        onChange={(e) => {
          setLabelTouched(true);
          setLabel(e.currentTarget.value);
        }}
      />
      {phase.step !== "idle" ? (
        <div className={s.progress}>
          <span className="num" role="status">
            {phase.step === "uploading" ? `Uploading… ${percent(phase.progress, { ratio: true, digits: 0 })}` : "Checking the file…"}
          </span>
          <div
            className={s.progressTrack}
            role="progressbar"
            aria-label="Upload progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={phase.step === "uploading" ? Math.round(phase.progress * 100) : 100}
          >
            <i style={{ width: `${phase.step === "uploading" ? Math.round(phase.progress * 100) : 100}%` }} />
          </div>
        </div>
      ) : null}
      <div className={s.formActions}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || picked?.status === "reading"} aria-busy={busy}>
          {busy ? "Uploading…" : "Upload deck"}
        </Button>
      </div>
    </form>
  );
}
