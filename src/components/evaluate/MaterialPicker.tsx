"use client";

import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { beginMaterialUploadAction, finishMaterialUploadAction } from "@/app/(app)/w/[slug]/raise/evaluations/new/actions";
import { Button } from "@/components/ui/Button";
import { ORDER_FILE_ROLE_LABEL, readability, type OrderFileRole, type Readability } from "@/lib/evaluate/material";
import { UPLOAD_RULES } from "@/lib/upload-rules";
import s from "./evaluate.module.css";
import { materialContentType, uploadDirect } from "./upload";
import { UploadRow, type UploadPhase } from "./UploadRow";

const RULE = UPLOAD_RULES.order_input;

export type MaterialEntry = {
  key: string;
  role: OrderFileRole;
  name: string;
  size: number;
  contentType: string;
  phase: UploadPhase;
  progress: number;
  fileId: string | null;
  error: string | null;
};

const SLOTS: { role: OrderFileRole; accept: string; multiple: boolean; hint: string }[] = [
  { role: "deck", accept: "application/pdf,.pdf", multiple: false, hint: "PDF. Required." },
  { role: "model", accept: ".pdf,.csv,.xlsx", multiple: false, hint: "Excel, PDF or CSV. Excel is read sheet by sheet." },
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

    const controller = new AbortController();
    controllers.current.set(key, controller);
    try {
      const outcome = await uploadDirect(
        file,
        contentType,
        { begin: (meta) => beginMaterialUploadAction(slug, meta), finish: (fileId) => finishMaterialUploadAction(slug, fileId) },
        (phase, progress) => update(key, { phase, progress }),
        controller.signal,
      );
      update(key, outcome.ok ? { phase: "ready", fileId: outcome.fileId } : { phase: "failed", error: outcome.error });
    } catch (uploadError) {
      // Removing the file aborts its upload; the entry is already gone.
      if (!(uploadError instanceof DOMException && uploadError.name === "AbortError")) throw uploadError;
    } finally {
      controllers.current.delete(key);
    }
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

/** How Claude reads each kind of file it can read. */
const READ_AS: Record<Extract<Readability, { readable: true }>["kind"], string> = {
  pdf: "Claude reads it page by page.",
  xlsx: "Claude reads it sheet by sheet.",
  docx: "Claude reads it paragraph by paragraph.",
  text: "Claude reads it as text.",
};

function FileRow({ entry, onRemove }: { entry: MaterialEntry; onRemove: () => void }) {
  const check = readability({ contentType: entry.contentType, sizeBytes: entry.size, status: "ready" });
  return (
    <UploadRow
      name={entry.name}
      size={entry.size}
      phase={entry.phase}
      progress={entry.progress}
      error={entry.error}
      onRemove={onRemove}
      ready={
        check.readable ? (
          <span className={s.fileStatus}>Uploaded. {READ_AS[check.kind]}</span>
        ) : (
          <span className={s.fileStatus} data-tone="warn">
            Uploaded. {check.reason}
          </span>
        )
      }
    />
  );
}
