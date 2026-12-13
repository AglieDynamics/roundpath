"use client";

import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { beginMaterialUploadAction, finishMaterialUploadAction } from "@/app/(app)/w/[slug]/raise/evaluations/new/actions";
import { Button } from "@/components/ui/Button";
import { ORDER_FILE_ROLE_LABEL, readability, type OrderFileRole } from "@/lib/evaluate/material";
import { fileSize, percent } from "@/lib/format";
import { UPLOAD_RULES } from "@/lib/upload-rules";
import s from "./evaluate.module.css";
import { materialContentType, putWithProgress } from "./upload";

const RULE = UPLOAD_RULES.order_input;

export type MaterialEntry = {
  key: string;
  role: OrderFileRole;
  name: string;
  size: number;
  contentType: string;
  phase: "uploading" | "verifying" | "ready" | "failed";
  progress: number;
  fileId: string | null;
  error: string | null;
};

const SLOTS: { role: OrderFileRole; accept: string; multiple: boolean; hint: string }[] = [
  { role: "deck", accept: "application/pdf,.pdf", multiple: false, hint: "PDF. Required." },
  { role: "model", accept: ".pdf,.csv,.xlsx", multiple: false, hint: "PDF or CSV is read; Excel is attached but not read yet." },
  { role: "document", accept: ".pdf,.csv,.xlsx,.docx", multiple: true, hint: "Anything else an investor would ask for: PDF is read best." },
];

/**
 * Upload slots for the deck, the model and other documents. Files go straight to storage
 * with progress, then are checked on the server. The parent keeps the entries.
 */
export function MaterialPicker({
  slug,
  entries,
  setEntries,
  disabled,
  error,
}: {
  slug: string;
  entries: MaterialEntry[];
  setEntries: Dispatch<SetStateAction<MaterialEntry[]>>;
  disabled: boolean;
  error?: string;
}) {
  const controllers = useRef(new Map<string, AbortController>());
  const inputs = useRef(new Map<OrderFileRole, HTMLInputElement>());

  // Leaving the page cancels uploads in flight.
  useEffect(() => {
    const live = controllers.current;
    return () => live.forEach((c) => c.abort());
  }, []);

  const update = (key: string, patch: Partial<MaterialEntry>) =>
    setEntries((list) => list.map((e) => (e.key === key ? { ...e, ...patch } : e)));

  const remove = (key: string) => {
    controllers.current.get(key)?.abort();
    controllers.current.delete(key);
    setEntries((list) => list.filter((e) => e.key !== key));
  };

  const upload = async (file: File, role: OrderFileRole) => {
    const key = crypto.randomUUID();
    const contentType = materialContentType(file);
    const base: MaterialEntry = { key, role, name: file.name, size: file.size, contentType: contentType ?? "", phase: "uploading", progress: 0, fileId: null, error: null };
    const single = role !== "document";
    if (single) entries.filter((e) => e.role === role).forEach((e) => remove(e.key));

    if (!contentType || (role === "deck" && contentType !== RULE.types[0])) {
      setEntries((list) => [...list, { ...base, phase: "failed", error: role === "deck" ? "Upload the deck as a PDF." : `Use ${RULE.label}.` }]);
      return;
    }
    if (file.size > RULE.maxBytes) {
      setEntries((list) => [...list, { ...base, phase: "failed", error: `That file is too large. Use ${RULE.label}.` }]);
      return;
    }
    setEntries((list) => [...list, base]);

    const begun = await beginMaterialUploadAction(slug, { filename: file.name, contentType, sizeBytes: file.size });
    if (!begun.ok) {
      update(key, { phase: "failed", error: begun.error });
      return;
    }
    const controller = new AbortController();
    controllers.current.set(key, controller);
    try {
      await putWithProgress(begun.data.uploadUrl, file, contentType, (progress) => update(key, { progress }), controller.signal);
    } catch (uploadError) {
      if (!(uploadError instanceof DOMException && uploadError.name === "AbortError")) {
        update(key, { phase: "failed", error: "The upload didn’t finish. Check your connection and try again." });
      }
      return;
    } finally {
      controllers.current.delete(key);
    }
    update(key, { phase: "verifying", progress: 1 });
    const finished = await finishMaterialUploadAction(slug, begun.data.fileId);
    update(key, finished.ok ? { phase: "ready", fileId: finished.data.fileId } : { phase: "failed", error: finished.error });
  };

  return (
    <div className={s.form}>
      {SLOTS.map((slot) => {
        const label = ORDER_FILE_ROLE_LABEL[slot.role];
        const list = entries.filter((e) => e.role === slot.role);
        const inputId = `material-${slot.role}`;
        return (
          <div key={slot.role} className={s.slot}>
            <div className={s.slotHead}>
              <div>
                <b>{slot.multiple ? "Other documents" : label}</b>
                <p className={s.small}>{slot.hint}</p>
              </div>
              <Button variant="secondary" size="small" disabled={disabled} onClick={() => inputs.current.get(slot.role)?.click()}>
                {list.length > 0 && !slot.multiple ? `Replace ${label.toLowerCase()}` : `Add ${slot.multiple ? "a document" : label.toLowerCase()}`}
              </Button>
              <input
                id={inputId}
                ref={(el) => {
                  if (el) inputs.current.set(slot.role, el);
                  else inputs.current.delete(slot.role);
                }}
                className={s.fileInput}
                type="file"
                accept={slot.accept}
                multiple={slot.multiple}
                tabIndex={-1}
                aria-hidden="true"
                onChange={(e) => {
                  const picked = [...(e.currentTarget.files ?? [])];
                  e.currentTarget.value = "";
                  picked.forEach((f) => void upload(f, slot.role));
                }}
              />
            </div>
            {list.length > 0 ? (
              <ul className={s.files}>
                {list.map((entry) => (
                  <FileRow key={entry.key} entry={entry} onRemove={() => remove(entry.key)} />
                ))}
              </ul>
            ) : null}
          </div>
        );
      })}
      {error ? (
        <p className={s.fileStatus} data-tone="error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function FileRow({ entry, onRemove }: { entry: MaterialEntry; onRemove: () => void }) {
  const check = readability({ contentType: entry.contentType, sizeBytes: entry.size, status: "ready" });
  const pct = Math.round(entry.progress * 100);
  return (
    <li className={s.fileRow}>
      <span className={s.fileName}>
        {entry.name} <span className={`${s.small} num`}>· {fileSize(entry.size)}</span>
      </span>
      <Button variant="ghost" size="small" onClick={onRemove} aria-label={`Remove ${entry.name}`}>
        Remove
      </Button>
      {entry.phase === "uploading" ? (
        <div className={s.fileStatus}>
          <span className="num" role="status">
            Uploading… {percent(entry.progress, { ratio: true, digits: 0 })}
          </span>
          <div className={s.progress} role="progressbar" aria-label={`Upload progress for ${entry.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <i style={{ width: `${pct}%` }} />
          </div>
        </div>
      ) : entry.phase === "verifying" ? (
        <span className={s.fileStatus} role="status">
          Checking the file…
        </span>
      ) : entry.phase === "failed" ? (
        <span className={s.fileStatus} data-tone="error" role="alert">
          {entry.error}
        </span>
      ) : !check.readable ? (
        <span className={s.fileStatus} data-tone="warn">
          Uploaded. {check.reason}
        </span>
      ) : (
        <span className={s.fileStatus}>Uploaded. {check.kind === "pdf" ? "Claude reads it page by page." : "Claude reads it as text."}</span>
      )}
    </li>
  );
}
