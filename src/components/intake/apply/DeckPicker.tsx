"use client";

import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { countPdfPages } from "@/components/viewer/pdfjs";
import { fileSize, integer, percent } from "@/lib/format";
import { looksLikePdf } from "@/lib/raise/decks-rules";
import { UPLOAD_RULES } from "@/lib/upload-rules";
import s from "./apply.module.css";

const RULE = UPLOAD_RULES.application_deck;

/** What the form needs from the deck: nothing yet, an upload in flight, or a stored file with its upload token. */
export type DeckValue = { status: "empty" } | { status: "busy" } | { status: "ready"; fileId: string; token: string };

type View =
  | { step: "empty" }
  | { step: "reading"; file: File }
  | { step: "uploading"; file: File; pageCount: number; progress: number }
  | { step: "ready"; file: File; pageCount: number }
  | { step: "failed"; file: File | null; message: string };

const intentSchema = z.object({ fileId: z.uuid(), uploadUrl: z.url(), uploadToken: z.string() });
const problemSchema = z.object({ error: z.string() });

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
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new UploadFailed(`Storage answered ${xhr.status}`)));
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

const DROPPED = "The upload didn’t finish. Check your connection and try again.";

/** Asks for an upload URL for this form; returns it, or a plain-words reason it was refused. */
async function requestIntent(slug: string, file: File): Promise<z.infer<typeof intentSchema> | { error: string }> {
  const response = await fetch(`/api/intake/${encodeURIComponent(slug)}/uploads`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filename: file.name, sizeBytes: file.size, contentType: "application/pdf" }),
  });
  // A body that isn't JSON (a proxy error page, say) is treated like an empty one below.
  const body: unknown = await response.json().catch(() => null);
  if (response.ok) {
    const intent = intentSchema.safeParse(body);
    return intent.success ? intent.data : { error: DROPPED };
  }
  const problem = problemSchema.safeParse(body);
  if (problem.success) return { error: problem.data.error };
  return { error: response.status === 404 ? "This form isn’t taking applications any more." : DROPPED };
}

/**
 * The deck field: checks the PDF in the browser, uploads it straight to storage with progress as
 * soon as it is chosen, and hands the form the stored file's id and upload token.
 */
export function DeckPicker({ slug, error, onChange }: { slug: string; error: string | undefined; onChange: (value: DeckValue) => void }) {
  const [view, setView] = useState<View>({ step: "empty" });
  const pickId = useRef(0);
  const abort = useRef<AbortController | null>(null);

  // Leaving the page cancels an upload in flight.
  useEffect(() => () => abort.current?.abort(), []);

  const fail = (file: File | null, message: string) => {
    setView({ step: "failed", file, message });
    onChange({ status: "empty" });
  };

  const choose = async (file: File | undefined) => {
    abort.current?.abort();
    const id = ++pickId.current;
    const current = () => id === pickId.current;
    if (!file) {
      setView({ step: "empty" });
      onChange({ status: "empty" });
      return;
    }
    if (!looksLikePdf(file)) return fail(file, `Use a ${RULE.label}.`);
    if (file.size > RULE.maxBytes) return fail(file, `That file is too large. Use a ${RULE.label}.`);

    onChange({ status: "busy" });
    setView({ step: "reading", file });
    let pageCount: number;
    try {
      pageCount = await countPdfPages(file);
    } catch (readFailure) {
      if (current()) fail(file, readError(readFailure));
      return;
    }
    if (!current()) return;

    let intent: Awaited<ReturnType<typeof requestIntent>>;
    try {
      intent = await requestIntent(slug, file);
    } catch {
      // A dropped connection before the upload starts reads the same as one during it.
      if (current()) fail(file, DROPPED);
      return;
    }
    if (!current()) return;
    if ("error" in intent) return fail(file, intent.error);

    const controller = new AbortController();
    abort.current = controller;
    setView({ step: "uploading", file, pageCount, progress: 0 });
    try {
      await putWithProgress(intent.uploadUrl, file, (progress) => setView({ step: "uploading", file, pageCount, progress }), controller.signal);
    } catch (uploadError) {
      if (current() && !(uploadError instanceof DOMException && uploadError.name === "AbortError")) fail(file, DROPPED);
      return;
    }
    if (!current()) return;
    setView({ step: "ready", file, pageCount });
    onChange({ status: "ready", fileId: intent.fileId, token: intent.uploadToken });
  };

  const message = view.step === "failed" ? view.message : error;
  const progress = view.step === "uploading" ? Math.round(view.progress * 100) : null;

  return (
    <div className={s.deck} data-invalid={message ? "true" : undefined}>
      <label className={s.group} htmlFor="deck">
        <span className={s.groupLegend}>Pitch deck</span>
        <input
          id="deck"
          name="deck"
          type="file"
          accept="application/pdf,.pdf"
          aria-invalid={message ? true : undefined}
          aria-describedby={["deck-hint", message ? "deck-error" : ""].filter(Boolean).join(" ")}
          onChange={(e) => void choose(e.currentTarget.files?.[0])}
        />
      </label>
      <span id="deck-hint" className={s.groupHint}>
        {RULE.label}. It uploads while you fill in the rest.
      </span>
      {view.step === "reading" ? (
        <p className={s.deckStatus} role="status">
          Checking {view.file.name}…
        </p>
      ) : null}
      {view.step === "uploading" ? (
        <div className={s.progress}>
          <span className="num" role="status">
            Uploading {integer(view.pageCount)} {view.pageCount === 1 ? "page" : "pages"} ·{" "}
            {percent(view.progress, { ratio: true, digits: 0 })}
          </span>
          <div
            className={s.progressTrack}
            role="progressbar"
            aria-label="Deck upload progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress ?? 0}
          >
            <i style={{ width: `${progress ?? 0}%` }} />
          </div>
        </div>
      ) : null}
      {view.step === "ready" ? (
        <p className={`${s.deckStatus} num`} role="status">
          <span className={s.deckReady}>Uploaded.</span> {view.file.name} · {integer(view.pageCount)}{" "}
          {view.pageCount === 1 ? "page" : "pages"} · {fileSize(view.file.size)}
        </p>
      ) : null}
      {message ? (
        <span id="deck-error" className={s.groupError}>
          {message}
        </span>
      ) : null}
    </div>
  );
}
