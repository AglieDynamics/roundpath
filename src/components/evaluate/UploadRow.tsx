import type { ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { fileSize, percent } from "@/lib/format";
import s from "./evaluate.module.css";

export type UploadPhase = "uploading" | "verifying" | "ready" | "failed";

/**
 * One file in an upload list: its name and size, a Remove button, and where the upload is
 * (progress, checking, the error, or `ready` once the server accepted it).
 */
export function UploadRow({
  name,
  size,
  phase,
  progress,
  error,
  ready,
  onRemove,
  disabled = false,
}: {
  name: string;
  size: number;
  phase: UploadPhase;
  progress: number;
  error: string | null;
  ready: ReactNode;
  onRemove: () => void;
  disabled?: boolean;
}) {
  const pct = Math.round(progress * 100);
  return (
    <li className={s.fileRow}>
      <span className={s.fileName}>
        {name} <span className={`${s.small} num`}>· {fileSize(size)}</span>
      </span>
      <Button variant="ghost" size="small" onClick={onRemove} aria-label={`Remove ${name}`} disabled={disabled}>
        Remove
      </Button>
      {phase === "uploading" ? (
        <div className={s.fileStatus}>
          <span className="num" role="status">
            Uploading… {percent(progress, { ratio: true, digits: 0 })}
          </span>
          <div className={s.progress} role="progressbar" aria-label={`Upload progress for ${name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <i style={{ width: `${pct}%` }} />
          </div>
        </div>
      ) : phase === "verifying" ? (
        <span className={s.fileStatus} role="status">
          Checking the file…
        </span>
      ) : phase === "failed" ? (
        <span className={s.fileStatus} data-tone="error" role="alert">
          {error}
        </span>
      ) : (
        ready
      )}
    </li>
  );
}
