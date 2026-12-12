"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { removeDealDocumentAction } from "@/app/(app)/w/[slug]/portfolio/deals/[id]/actions";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import { date, fileSize, percent } from "@/lib/format";
import type { DealDocument } from "@/lib/portfolio/deals";
import { DEAL_DOCUMENT_LABEL_MAX } from "@/lib/portfolio/deals-rules";
import { labelFromFilename } from "@/lib/raise/decks-rules";
import { DEAL_FILE_ACCEPT, DEAL_FILE_RULE, dealFileProblem, uploadDealDocument } from "./upload";
import s from "./deals.module.css";

/** The deal's deck and other PDFs: open through the audited file route, add, remove. */
export function DealDocuments({
  slug,
  dealId,
  documents,
  canEdit,
}: {
  slug: string;
  dealId: string;
  documents: DealDocument[];
  canEdit: boolean;
}) {
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className={s.stack}>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {documents.length === 0 ? (
        <p className={s.muted}>No documents yet. {canEdit ? "Add the deck or any other PDF below." : ""}</p>
      ) : (
        <ul className={s.list} aria-label="Documents">
          {documents.map((doc) => (
            <li key={doc.id}>
              <span>
                <a href={`/api/files/${doc.fileId}`} target="_blank" rel="noopener noreferrer" className={s.inlineLink}>
                  {doc.label}
                </a>
                <small className="num">
                  {doc.filename} · {fileSize(doc.sizeBytes)} · {date(doc.createdAt)}
                  {doc.uploadedBy ? ` · ${doc.uploadedBy}` : ""}
                </small>
              </span>
              {canEdit ? (
                confirming === doc.id ? (
                  <span className={s.formFoot}>
                    <Button variant="secondary" disabled={pending} onClick={() => setConfirming(null)}>
                      Keep
                    </Button>
                    <Button
                      variant="danger"
                      disabled={pending}
                      onClick={() =>
                        start(async () => {
                          setError(null);
                          const r = await removeDealDocumentAction(slug, doc.id);
                          if (!r.ok) setError(r.error);
                          setConfirming(null);
                        })
                      }
                    >
                      {pending ? "Removing…" : "Delete file"}
                    </Button>
                  </span>
                ) : (
                  <Button variant="ghost" onClick={() => setConfirming(doc.id)} aria-label={`Remove ${doc.label}`}>
                    Remove
                  </Button>
                )
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canEdit ? <DocumentUpload slug={slug} dealId={dealId} first={documents.length === 0} /> : null}
    </div>
  );
}

type Phase = { step: "idle" } | { step: "uploading"; progress: number };

function DocumentUpload({ slug, dealId, first }: { slug: string; dealId: string; first: boolean }) {
  const [file, setFile] = useState<File | null>(null);
  const [label, setLabel] = useState("");
  const [labelTouched, setLabelTouched] = useState(false);
  const [phase, setPhase] = useState<Phase>({ step: "idle" });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);

  const fileError = file ? (dealFileProblem(file) ?? undefined) : undefined;
  const busy = pending || phase.step !== "idle";

  return (
    <form
      className={s.stack}
      aria-label="Add a document"
      onSubmit={(e) => {
        e.preventDefault();
        if (!file || fileError) return;
        start(async () => {
          setError(null);
          const controller = new AbortController();
          abort.current = controller;
          setPhase({ step: "uploading", progress: 0 });
          const r = await uploadDealDocument({
            slug,
            dealId,
            file,
            label: label.trim() || labelFromFilename(file.name),
            onProgress: (progress) => setPhase({ step: "uploading", progress }),
            signal: controller.signal,
          });
          abort.current = null;
          setPhase({ step: "idle" });
          if (r.ok) {
            setFile(null);
            setLabel("");
            setLabelTouched(false);
            if (fileInput.current) fileInput.current.value = "";
          } else if (!r.cancelled) {
            setError(r.error);
          }
        });
      }}
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      <fieldset className={s.formGrid} disabled={busy}>
        <legend className="visually-hidden">Add a document</legend>
        <TextField
          ref={fileInput}
          id={`deal-doc-file-${dealId}`}
          label={first ? "Deck or other document" : "Another document"}
          name="file"
          type="file"
          accept={DEAL_FILE_ACCEPT}
          hint={DEAL_FILE_RULE.label}
          error={fileError}
          onChange={(e) => {
            const picked = e.currentTarget.files?.[0] ?? null;
            setFile(picked);
            if (picked && !labelTouched) setLabel(first ? "Deck" : labelFromFilename(picked.name));
          }}
        />
        <TextField
          id={`deal-doc-label-${dealId}`}
          label="Label"
          name="label"
          maxLength={DEAL_DOCUMENT_LABEL_MAX}
          placeholder="Financial model"
          value={label}
          onChange={(e) => {
            setLabelTouched(true);
            setLabel(e.target.value);
          }}
        />
      </fieldset>
      {phase.step === "uploading" ? (
        <div className={s.progress}>
          <span className="num" role="status">
            Uploading… {percent(phase.progress, { ratio: true, digits: 0 })}
          </span>
          <div
            className={s.progressTrack}
            role="progressbar"
            aria-label="Upload progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(phase.progress * 100)}
          >
            <i style={{ width: `${Math.round(phase.progress * 100)}%` }} />
          </div>
        </div>
      ) : null}
      <div className={s.formFoot}>
        <Button type="submit" variant="secondary" disabled={busy || !file || Boolean(fileError)}>
          {busy ? "Uploading…" : "Upload PDF"}
        </Button>
      </div>
    </form>
  );
}
