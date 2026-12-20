"use client";

import { useState } from "react";
import { SectorPicker } from "@/components/portfolio/sourcing/SectorPicker";
import { SelectField, TextAreaField, TextField } from "@/components/ui/Field";
import type { FieldErrors } from "@/lib/action-result";
import { DEAL_NOTES_MAX, MAX_DEAL_SECTORS } from "@/lib/portfolio/deals-rules";
import { COMPANY_STAGE_LABEL, COMPANY_STAGES, CURRENCIES, type CompanyStage } from "@/lib/taxonomy";
import s from "./deals.module.css";

export type DealFieldValues = {
  companyName: string;
  website: string | null;
  companyStage: CompanyStage | null;
  sectors: string[];
  country: string | null;
  roundSize: number | null;
  currency: string;
  ownerId: string | null;
  nextStep: string | null;
  dueDate: string | null;
  notes: string | null;
};

export type MemberOption = { userId: string; name: string };

const STAGE_OPTIONS = [{ value: "", label: "Not set" }, ...COMPANY_STAGES.map((st) => ({ value: st, label: COMPANY_STAGE_LABEL[st] }))];
const CURRENCY_OPTIONS = CURRENCIES.map((c) => ({ value: c, label: c }));

/**
 * The company, owner and next-step fields shared by the add-deal dialog and the deal page.
 * Uncontrolled except for sectors; the form reads them with FormData.
 */
export function DealFields({
  values,
  members,
  countries,
  errors,
  idPrefix,
}: {
  values: DealFieldValues;
  members: readonly MemberOption[];
  countries: readonly string[];
  errors: FieldErrors;
  /** Keeps field ids unique when two forms share a page. */
  idPrefix: string;
}) {
  const [sectors, setSectors] = useState<string[]>(values.sectors);
  const countryOptions = [
    { value: "", label: "Not set" },
    ...(values.country && !countries.includes(values.country) ? [{ value: values.country, label: values.country }] : []),
    ...countries.map((c) => ({ value: c, label: c })),
  ];
  const ownerOptions = [{ value: "", label: "No owner" }, ...members.map((m) => ({ value: m.userId, label: m.name }))];
  const id = (name: string) => `${idPrefix}-${name}`;

  return (
    <>
      <TextField
        id={id("companyName")}
        label="Company"
        name="companyName"
        required
        maxLength={120}
        autoComplete="organization"
        defaultValue={values.companyName}
        error={errors.companyName}
      />
      <TextField
        id={id("website")}
        label="Website"
        name="website"
        inputMode="url"
        autoComplete="url"
        placeholder="acme.com"
        defaultValue={values.website ?? ""}
        error={errors.website}
      />
      <SelectField
        id={id("companyStage")}
        label="Company stage"
        name="companyStage"
        options={STAGE_OPTIONS}
        defaultValue={values.companyStage ?? ""}
        error={errors.companyStage}
      />
      <SelectField id={id("country")} label="Country" name="country" options={countryOptions} defaultValue={values.country ?? ""} error={errors.country} />
      <div className={s.amount}>
        <TextField
          id={id("roundSize")}
          label="Round size"
          name="roundSize"
          inputMode="decimal"
          autoComplete="off"
          placeholder="2m"
          defaultValue={values.roundSize ?? ""}
          error={errors.roundSize}
        />
        <SelectField id={id("currency")} label="Currency" name="currency" options={CURRENCY_OPTIONS} defaultValue={values.currency} error={errors.currency} />
      </div>
      <SelectField id={id("ownerId")} label="Owner" name="ownerId" options={ownerOptions} defaultValue={values.ownerId ?? ""} error={errors.ownerId} />
      <div className={s.wide}>
        <SectorPicker legend="Sectors" name="sectors" value={sectors} onChange={setSectors} max={MAX_DEAL_SECTORS} error={errors.sectors} />
      </div>
      <TextField
        id={id("nextStep")}
        label="Next step"
        name="nextStep"
        maxLength={200}
        placeholder="Founder call"
        defaultValue={values.nextStep ?? ""}
        error={errors.nextStep}
      />
      <TextField id={id("dueDate")} label="Next step due" name="dueDate" type="date" defaultValue={values.dueDate ?? ""} error={errors.dueDate} />
      <TextAreaField
        id={id("notes")}
        className={s.wide}
        label="Notes"
        name="notes"
        rows={5}
        maxLength={DEAL_NOTES_MAX}
        defaultValue={values.notes ?? ""}
        error={errors.notes}
      />
    </>
  );
}
