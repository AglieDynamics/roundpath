"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { addDealAction } from "@/app/(app)/w/[slug]/portfolio/deals/actions";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { SelectField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { FieldErrors } from "@/lib/action-result";
import { fileSize, percent } from "@/lib/format";
import { DEAL_SOURCE_LABEL, MANUAL_DEAL_SOURCES } from "@/lib/portfolio/deals-rules";
import { DealFields, type MemberOption } from "./DealFields";
import { dealFileProblem, uploadDealDocument } from "./upload";
import s from "./deals.module.css";

const SOURCE_OPTIONS = MANUAL_DEAL_SOURCES.map((source) => ({ value: source, label: DEAL_SOURCE_LABEL[source] }));

type Phase = { step: "idle" } | { step: "saving" } | { step: "uploading"; progress: number };

/** Adds a deal by hand, optionally with its deck. The deal starts in Inbound. */
export function AddDealButton({
  slug,
  members,
  countries,
  currentUserId,
  disabled,
}: {
  slug: string;
  members: readonly MemberOption[];
  countries: readonly string[];
  currentUserId: string;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={disabled}>
        Add deal
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Add a deal">
        <AddDealForm slug={slug} members={members} countries={countries} currentUserId={currentUserId} onDone={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

function AddDealForm({
  slug,
  members,
  countries,
  currentUserId,
  onDone,
}: {
  slug: string;
  members: readonly MemberOption[];
  countries: readonly string[];
  currentUserId: string;
  onDone: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [file, setFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<Phase>({ step: "idle" });
  /** Set once the deal exists but its deck didn't upload, so the person can open it and retry. */
  const [orphan, setOrphan] = useState<{ id: string; name: string } | null>(null);
  const [pending, start] = useTransition();
  const abort = useRef<AbortController | null>(null);

  // Closing the dialog cancels an upload in flight.
  useEffect(() => () => abort.current?.abort(), []);

  const busy = pending || phase.step !== "idle";
  const fileError = file ? (dealFileProblem(file) ?? undefined) : undefined;

  if (orphan) {
    return (
      <div className={s.stack}>
        <Alert tone="warn" title={`${orphan.name} is in Inbound`}>
          The deck didn’t upload: {error} Open the deal to add it again.
        </Alert>
        <div className={s.formFoot}>
          <Button variant="secondary" onClick={onDone}>
            Close
          </Button>
          <ButtonLink href={`/w/${slug}/portfolio/deals/${orphan.id}`}>Open {orphan.name}</ButtonLink>
        </div>
      </div>
    );
  }

  return (
    <form
      className={s.stack}
      onSubmit={(e) => {
        e.preventDefault();
        if (file && dealFileProblem(file)) return;
        const data = new FormData(e.currentTarget);
        data.delete("deck");
        const companyName = String(data.get("companyName") ?? "");
        start(async () => {
          setError(null);
          setFieldErrors({});
          setPhase({ step: "saving" });
          const created = await addDealAction(slug, data);
          if (!created.ok) {
            setPhase({ step: "idle" });
            setError(created.error);
            setFieldErrors(created.fieldErrors ?? {});
            return;
          }
          if (!file) {
            setPhase({ step: "idle" });
            onDone();
            return;
          }
          const controller = new AbortController();
          abort.current = controller;
          setPhase({ step: "uploading", progress: 0 });
          const uploaded = await uploadDealDocument({
            slug,
            dealId: created.data.id,
            file,
            label: "Deck",
            onProgress: (progress) => setPhase({ step: "uploading", progress }),
            signal: controller.signal,
          });
          abort.current = null;
          setPhase({ step: "idle" });
          if (uploaded.ok) {
            onDone();
          } else if (!uploaded.cancelled) {
            setError(uploaded.error);
            setOrphan({ id: created.data.id, name: companyName });
          }
        });
      }}
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      <fieldset className={s.formGrid} disabled={busy}>
        <legend className="visually-hidden">Company and next step</legend>
        <DealFields
          idPrefix="add-deal"
          values={{
            companyName: "",
            website: null,
            companyStage: null,
            sectors: [],
            country: null,
            roundSize: null,
            currency: "EUR",
            ownerId: currentUserId,
            nextStep: null,
            dueDate: null,
            notes: null,
          }}
          members={members}
          countries={countries}
          errors={fieldErrors}
        />
        <SelectField id="add-deal-source" label="Where it came from" name="source" options={SOURCE_OPTIONS} defaultValue="manual" error={fieldErrors.source} />
        <TextField
          id="add-deal-deck"
          label="Deck (optional)"
          name="deck"
          type="file"
          accept="application/pdf,.pdf"
          hint="A PDF. Add other documents on the deal page."
          error={fileError}
          onChange={(e) => setFile(e.currentTarget.files?.[0] ?? null)}
        />
      </fieldset>
      {file && !fileError ? (
        <p className={`${s.fileSummary} num`}>
          {file.name} · {fileSize(file.size)}
        </p>
      ) : null}
      {phase.step === "uploading" ? (
        <div className={s.progress}>
          <span className="num" role="status">
            Uploading the deck… {percent(phase.progress, { ratio: true, digits: 0 })}
          </span>
          <div
            className={s.progressTrack}
            role="progressbar"
            aria-label="Deck upload progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(phase.progress * 100)}
          >
            <i style={{ width: `${Math.round(phase.progress * 100)}%` }} />
          </div>
        </div>
      ) : null}
      <div className={s.formFoot}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || Boolean(fileError)} aria-busy={busy}>
          {phase.step === "saving" ? "Adding…" : phase.step === "uploading" ? "Uploading…" : "Add deal"}
        </Button>
      </div>
    </form>
  );
}
