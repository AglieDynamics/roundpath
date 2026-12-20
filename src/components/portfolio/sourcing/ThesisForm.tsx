"use client";

import { useState, useTransition } from "react";
import { saveThesisAction } from "@/app/(app)/w/[slug]/portfolio/sourcing/actions";
import { Button } from "@/components/ui/Button";
import { Checkbox, SelectField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { ActionResult } from "@/lib/action-result";
import { isCurrency, isSector } from "@/lib/portfolio/deals-rules";
import type { ThesisInput } from "@/lib/portfolio/thesis";
import { COMPANY_STAGE_LABEL, COMPANY_STAGES, CURRENCIES } from "@/lib/taxonomy";
import { CountryPicker } from "./CountryPicker";
import { SectorPicker } from "./SectorPicker";
import s from "./sourcing.module.css";

const CURRENCY_OPTIONS = CURRENCIES.map((c) => ({ value: c, label: c }));

/** Edits the thesis that ranks Sourcing: stages, sectors, countries, round and cheque ranges, digest. */
export function ThesisForm({
  slug,
  initial,
  countries,
  regions,
  canEdit,
  onSaved,
}: {
  slug: string;
  initial: ThesisInput;
  countries: readonly string[];
  regions: readonly { name: string; countries: readonly string[] }[];
  canEdit: boolean;
  onSaved?: () => void;
}) {
  const [draft, setDraft] = useState<ThesisInput>(initial);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {};
  const set = (patch: Partial<ThesisInput>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setResult(null);
  };

  return (
    <form
      className={s.stack}
      aria-label="Your thesis"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveThesisAction(slug, draft);
          setResult(r);
          if (r.ok) onSaved?.();
        });
      }}
    >
      {result && !result.ok ? <Alert tone="error">{result.error}</Alert> : null}
      <fieldset className={s.fieldset} disabled={!canEdit} aria-describedby={errors.stages ? "thesis-stages-error" : undefined}>
        <legend>Stages</legend>
        <div className={s.chips}>
          {COMPANY_STAGES.map((stage) => (
            <label key={stage} className={s.chip}>
              <input
                type="checkbox"
                checked={draft.stages.includes(stage)}
                onChange={(e) => set({ stages: e.target.checked ? [...draft.stages, stage] : draft.stages.filter((v) => v !== stage) })}
              />
              <span>{COMPANY_STAGE_LABEL[stage]}</span>
            </label>
          ))}
        </div>
        {errors.stages ? (
          <p id="thesis-stages-error" className={s.pickerError}>
            {errors.stages}
          </p>
        ) : null}
      </fieldset>
      <SectorPicker
        legend="Sectors"
        name="sectors"
        value={draft.sectors}
        onChange={(sectors) => set({ sectors: sectors.filter(isSector) })}
        error={errors.sectors}
        disabled={!canEdit}
      />
      <CountryPicker
        countries={countries}
        regions={regions}
        value={draft.countries}
        onChange={(next) => set({ countries: next })}
        error={errors.countries}
        disabled={!canEdit}
      />
      <div className={s.formGrid}>
        <fieldset disabled={!canEdit}>
          <SelectField
            className={s.wide}
            label="Currency"
            name="currency"
            options={CURRENCY_OPTIONS}
            value={draft.currency}
            onChange={(e) => {
              const currency = e.target.value;
              if (isCurrency(currency)) set({ currency });
            }}
            hint="Round sizes in another currency score neutral on size."
            error={errors.currency}
          />
          <TextField label="Smallest round" name="roundMin" inputMode="decimal" autoComplete="off" placeholder="500k" value={draft.roundMin} onChange={(e) => set({ roundMin: e.target.value })} error={errors.roundMin} />
          <TextField label="Largest round" name="roundMax" inputMode="decimal" autoComplete="off" placeholder="5m" value={draft.roundMax} onChange={(e) => set({ roundMax: e.target.value })} error={errors.roundMax} />
          <TextField label="Smallest cheque" name="chequeMin" inputMode="decimal" autoComplete="off" placeholder="100k" value={draft.chequeMin} onChange={(e) => set({ chequeMin: e.target.value })} error={errors.chequeMin} />
          <TextField label="Largest cheque" name="chequeMax" inputMode="decimal" autoComplete="off" placeholder="1m" value={draft.chequeMax} onChange={(e) => set({ chequeMax: e.target.value })} error={errors.chequeMax} />
        </fieldset>
      </div>
      <Checkbox
        label="Email the team new matches scoring 70 or more each week"
        checked={draft.weeklyDigest}
        disabled={!canEdit}
        onChange={(e) => set({ weeklyDigest: e.target.checked })}
      />
      {canEdit ? (
        <div className={s.formFoot}>
          {result?.ok && !pending ? (
            <span className={s.saved} role="status">
              Saved
            </span>
          ) : null}
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save thesis"}
          </Button>
        </div>
      ) : null}
    </form>
  );
}
