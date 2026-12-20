"use client";

import Image from "next/image";
import { useEffect, useRef, useState, useTransition } from "react";
import { beginLogoUploadAction, finishLogoUploadAction, removeLogoAction } from "@/app/(app)/w/[slug]/settings/pitch-form/actions";
import { uploadDirect } from "@/components/evaluate/upload";
import { UploadRow, type UploadPhase } from "@/components/evaluate/UploadRow";
import { Button } from "@/components/ui/Button";
import { Alert } from "@/components/ui/States";
import { fileSize } from "@/lib/format";
import { acceptFor, contentTypeOf, UPLOAD_RULES } from "@/lib/upload-rules";
import s from "./form-settings.module.css";

const RULE = UPLOAD_RULES.logo;
type LogoType = (typeof RULE.types)[number];

function isLogoType(value: string): value is LogoType {
  return (RULE.types as readonly string[]).includes(value);
}

export type CurrentLogo = { fileId: string; filename: string; sizeBytes: number };

type Upload = { name: string; size: number; phase: UploadPhase; progress: number; error: string | null };

/**
 * The pitch form's logo: shown above the investor's name on the hosted and embedded form.
 * The image goes straight to storage with progress, is checked on the server (type, size and
 * signature) and replaces the current logo once it passes.
 */
export function LogoUpload({
  slug,
  investorName,
  logo,
  locked,
}: {
  slug: string;
  investorName: string;
  logo: CurrentLogo | null;
  /** Why the logo can't be changed (viewer role, read-only workspace), or null when it can. */
  locked: string | null;
}) {
  const [upload, setUpload] = useState<Upload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removing, startRemove] = useTransition();
  const picker = useRef<HTMLInputElement>(null);
  const controller = useRef<AbortController | null>(null);

  // Leaving the page cancels an upload in flight.
  useEffect(() => () => controller.current?.abort(), []);

  const busy = removing || upload?.phase === "uploading" || upload?.phase === "verifying";
  const disabled = locked !== null || busy;

  const start = async (file: File) => {
    setError(null);
    const contentType = contentTypeOf(file);
    const base: Upload = { name: file.name, size: file.size, phase: "uploading", progress: 0, error: null };
    if (!isLogoType(contentType) || file.size > RULE.maxBytes) {
      setUpload({ ...base, phase: "failed", error: `Use a ${RULE.label}.` });
      return;
    }
    setUpload(base);
    const abort = new AbortController();
    controller.current = abort;
    try {
      const outcome = await uploadDirect(
        file,
        contentType,
        { begin: (meta) => beginLogoUploadAction(slug, meta), finish: (fileId) => finishLogoUploadAction(slug, fileId) },
        (phase, progress) => setUpload((current) => (current ? { ...current, phase, progress } : current)),
        abort.signal,
      );
      setUpload(outcome.ok ? null : { ...base, phase: "failed", error: outcome.error });
    } catch (uploadError) {
      // Cancelling clears the row already.
      if (!(uploadError instanceof DOMException && uploadError.name === "AbortError")) throw uploadError;
    } finally {
      controller.current = null;
    }
  };

  const cancel = () => {
    controller.current?.abort();
    setUpload(null);
  };

  const remove = () =>
    startRemove(async () => {
      setError(null);
      const result = await removeLogoAction(slug);
      if (!result.ok) setError(result.error);
    });

  return (
    <div className={s.logoBlock}>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className={s.logoRow}>
        <div className={s.logoFrame} data-empty={logo ? undefined : "true"}>
          {logo ? (
            <Image className={s.logoImage} src={`/api/files/${logo.fileId}`} alt={investorName} width={200} height={56} unoptimized />
          ) : (
            <span className={s.muted}>No logo</span>
          )}
        </div>
        <div className={s.logoText}>
          {logo ? (
            <p>
              {logo.filename} <span className={`${s.muted} num`}>· {fileSize(logo.sizeBytes)}</span>
            </p>
          ) : (
            <p>Your name shows on its own until you add a logo.</p>
          )}
          <p className={s.muted}>
            {RULE.label}. Shown above {investorName} on the form, with your name as its text alternative.
          </p>
        </div>
      </div>

      {upload ? (
        <ul className={s.logoUpload}>
          <UploadRow
            name={upload.name}
            size={upload.size}
            phase={upload.phase}
            progress={upload.progress}
            error={upload.error}
            ready={null}
            onRemove={cancel}
          />
        </ul>
      ) : null}

      <div className={s.formActions}>
        <Button variant="secondary" disabled={disabled} aria-busy={busy} onClick={() => picker.current?.click()}>
          {upload?.phase === "verifying" ? "Checking the image…" : busy && !removing ? "Uploading…" : logo ? "Replace logo" : "Upload a logo"}
        </Button>
        {logo ? (
          <Button variant="ghost" disabled={disabled} aria-busy={removing} onClick={remove}>
            {removing ? "Removing…" : "Remove logo"}
          </Button>
        ) : null}
        {locked ? <span className={s.muted}>{locked}</span> : null}
        <input
          ref={picker}
          className={s.fileInput}
          type="file"
          accept={acceptFor("logo")}
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (file) void start(file);
          }}
        />
      </div>
    </div>
  );
}
