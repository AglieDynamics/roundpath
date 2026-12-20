"use client";

import { useState, useTransition, type FormEvent } from "react";
import { saveHubspotSettingsAction } from "@/app/(app)/w/[slug]/settings/hubspot/actions";
import { Button } from "@/components/ui/Button";
import { Checkbox, SelectField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { FieldErrors } from "@/lib/action-result";
import { integer } from "@/lib/format";
import { initialMapping, suggestStageMapping, type DealPipeline, type StageMapping, type SyncSettings } from "@/lib/integrations/hubspot/mapping";
import { DEAL_STAGE_LABEL, DEAL_STAGES, type DealStage } from "@/lib/taxonomy";
import s from "./hubspot.module.css";

type Result = { ok: true; queued: number } | { ok: false; error: string; fieldErrors: FieldErrors };

const STAGE_HINT: Partial<Record<DealStage, string>> = {
  closed: "Usually your closed-won stage",
  passed: "Usually your closed-lost stage",
};

function dealsLabel(n: number): string {
  return `${integer(n)} deal${n === 1 ? "" : "s"}`;
}

/** Pipeline picker and the HubSpot stage for each RoundPath stage, with an optional send-all. */
export function HubspotSettingsForm({
  slug,
  pipelines,
  saved,
  dealCount,
  locked,
}: {
  slug: string;
  /** The account's live pipelines. */
  pipelines: readonly [DealPipeline, ...DealPipeline[]];
  saved: SyncSettings | null;
  dealCount: number;
  /** Why the settings can't change (not an owner, read-only workspace), or null when they can. */
  locked: string | null;
}) {
  const startPipeline = pipelines.find((p) => p.id === saved?.pipelineId) ?? pipelines[0];
  const start = initialMapping(startPipeline, saved);
  const [pipelineId, setPipelineId] = useState(startPipeline.id);
  const [mapping, setMapping] = useState<StageMapping | null>(start.mapping);
  const [backfill, setBackfill] = useState(saved === null && dealCount > 0);
  const [result, setResult] = useState<Result | null>(null);
  const [pending, startTransition] = useTransition();

  const pipeline = pipelines.find((p) => p.id === pipelineId) ?? startPipeline;
  const stageOptions = pipeline.stages.map((stage) => ({ value: stage.id, label: stage.label }));
  const errors = result && !result.ok ? result.fieldErrors : {};
  const disabled = locked !== null || pending;
  const firstSetup = saved === null;

  const choosePipeline = (id: string) => {
    const next = pipelines.find((p) => p.id === id);
    if (!next) return;
    setPipelineId(next.id);
    setMapping(suggestStageMapping(next));
    setResult(null);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!mapping) return;
    startTransition(async () => {
      const outcome = await saveHubspotSettingsAction(slug, { pipelineId, stages: mapping, backfill });
      if (outcome.ok) {
        setResult({ ok: true, queued: outcome.data.queued });
        setBackfill(false);
      } else {
        setResult({ ok: false, error: outcome.error, fieldErrors: outcome.fieldErrors ?? {} });
      }
    });
  };

  return (
    <form className={s.form} onSubmit={submit} noValidate>
      {locked ? <Alert>{locked}</Alert> : null}
      {start.replaced && pipelineId === startPipeline.id ? (
        <Alert tone="warn">A stage you chose earlier is no longer in this pipeline. Check the stages below and save.</Alert>
      ) : null}
      {result && !result.ok ? <Alert tone="error">{result.error}</Alert> : null}
      {result?.ok ? (
        <Alert tone="ok">
          {result.queued > 0
            ? `Saved. ${dealsLabel(result.queued)} are on their way to HubSpot.`
            : "Saved. Deals go to HubSpot as you add, edit or move them."}
        </Alert>
      ) : null}

      <SelectField
        label="HubSpot pipeline"
        name="pipelineId"
        value={pipelineId}
        onChange={(e) => choosePipeline(e.target.value)}
        options={pipelines.map((p) => ({ value: p.id, label: p.label }))}
        disabled={disabled}
        error={errors.pipelineId}
        hint={pipelines.length > 1 ? "Deals go to this pipeline. Choosing another one suggests stages again." : undefined}
        className={s.pipeline}
      />

      {mapping ? (
        <fieldset className={s.stages} disabled={disabled}>
          <legend>Stages</legend>
          <p className={s.stagesHint}>When a deal moves in RoundPath, it moves to this stage in HubSpot.</p>
          <div className={s.mapping}>
            {DEAL_STAGES.map((stage) => (
              <SelectField
                key={stage}
                label={DEAL_STAGE_LABEL[stage]}
                name={`stage-${stage}`}
                value={mapping[stage]}
                onChange={(e) => setMapping({ ...mapping, [stage]: e.target.value })}
                options={stageOptions}
                hint={STAGE_HINT[stage]}
                error={errors[`stages.${stage}`]}
              />
            ))}
          </div>
        </fieldset>
      ) : (
        <Alert tone="warn">This pipeline has no stages. Add stages to it in HubSpot, or choose another pipeline.</Alert>
      )}

      <div className={s.formFoot}>
        {dealCount > 0 ? (
          <Checkbox
            label={firstSetup ? `Send the ${dealsLabel(dealCount)} already in RoundPath now` : `Send all ${dealsLabel(dealCount)} again now`}
            checked={backfill}
            onChange={(e) => setBackfill(e.target.checked)}
            disabled={disabled}
          />
        ) : (
          <span className={s.muted}>New deals go to HubSpot as you add them.</span>
        )}
        <Button type="submit" disabled={disabled || !mapping} aria-busy={pending}>
          {pending ? "Saving…" : firstSetup ? "Save and start syncing" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
