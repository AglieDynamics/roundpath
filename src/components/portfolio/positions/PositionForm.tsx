"use client";

import { useState } from "react";
import { createPositionAction, updatePositionAction } from "@/app/(app)/w/[slug]/portfolio/positions/actions";
import { Button } from "@/components/ui/Button";
import { Checkbox, SelectField, TextAreaField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import { isoDate } from "@/lib/format";
import { needsFx } from "@/lib/portfolio/fx";
import { INSTRUMENTS, INSTRUMENT_LABEL, isConvertible, type Instrument } from "@/lib/portfolio/positions-rules";
import { CURRENCIES } from "@/lib/taxonomy";
import { DialogButton } from "./DialogButton";
import { field, useActionForm } from "./use-action-form";
import s from "./holdings.module.css";

export type VehicleOption = { id: string; name: string; currency: string };
export type CompanyOption = { id: string; name: string };

export type PositionFormValues = {
  id: string;
  vehicleId: string;
  companyId: string;
  instrument: Instrument;
  currency: string;
  investedOn: string;
  cost: number;
  fxRate: number;
  fxDate: string | null;
  ownershipPct: number | null;
  shares: number | null;
  valuationCap: number | null;
  discountPct: number | null;
  interestPct: number | null;
  maturityOn: string | null;
  notes: string | null;
  /** Instrument is fixed once a conversion involves the position. */
  instrumentLocked: boolean;
};

const text = (v: number | null | undefined) => (v == null ? "" : String(v));

export function PositionForm({
  slug,
  vehicles,
  companies,
  position,
  defaultCompanyId,
  onDone,
}: {
  slug: string;
  vehicles: VehicleOption[];
  companies: CompanyOption[];
  position: PositionFormValues | null;
  defaultCompanyId?: string;
  onDone: () => void;
}) {
  const { pending, failure, errors, run } = useActionForm();
  const [vehicleId, setVehicleId] = useState(position?.vehicleId ?? vehicles[0]?.id ?? "");
  const vehicleCurrency = vehicles.find((v) => v.id === vehicleId)?.currency ?? "EUR";
  const [currency, setCurrency] = useState(position?.currency ?? vehicleCurrency);
  const [instrument, setInstrument] = useState<Instrument>(position?.instrument ?? "equity");
  const today = isoDate(new Date());
  const fx = needsFx(currency, vehicleCurrency);

  return (
    <form
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const input = {
          vehicleId,
          companyId: field(data, "companyId"),
          instrument,
          currency,
          investedOn: field(data, "investedOn"),
          cost: field(data, "cost"),
          fxRate: fx ? field(data, "fxRate") : "",
          fxDate: fx ? field(data, "fxDate") : "",
          ownershipPct: field(data, "ownershipPct"),
          shares: field(data, "shares"),
          valuationCap: field(data, "valuationCap"),
          discountPct: field(data, "discountPct"),
          interestPct: field(data, "interestPct"),
          maturityOn: field(data, "maturityOn"),
          notes: field(data, "notes"),
        };
        run<unknown>(
          () =>
            position
              ? updatePositionAction(slug, position.id, input)
              : createPositionAction(slug, { ...input, recordInvestment: data.get("recordInvestment") === "on" }),
          onDone,
        );
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      <div className={s.grid2}>
        <SelectField
          label="Vehicle"
          name="vehicleId"
          value={vehicleId}
          onChange={(e) => {
            setVehicleId(e.currentTarget.value);
            if (!position) setCurrency(vehicles.find((v) => v.id === e.currentTarget.value)?.currency ?? currency);
          }}
          disabled={position != null}
          hint={position ? "A position stays in the vehicle it was bought through." : undefined}
          options={vehicles.map((v) => ({ value: v.id, label: `${v.name} (${v.currency})` }))}
          error={errors.vehicleId}
        />
        <SelectField
          label="Company"
          name="companyId"
          defaultValue={position?.companyId ?? defaultCompanyId ?? companies[0]?.id}
          options={companies.map((c) => ({ value: c.id, label: c.name }))}
          error={errors.companyId}
        />
      </div>
      <div className={s.grid2}>
        <SelectField
          label="Instrument"
          name="instrument"
          value={instrument}
          onChange={(e) => {
            const next = INSTRUMENTS.find((i) => i === e.currentTarget.value);
            if (next) setInstrument(next);
          }}
          disabled={position?.instrumentLocked}
          options={INSTRUMENTS.map((i) => ({ value: i, label: INSTRUMENT_LABEL[i] }))}
          error={errors.instrument}
        />
        <TextField
          label="Invested on"
          name="investedOn"
          type="date"
          max={today}
          required
          defaultValue={position?.investedOn}
          error={errors.investedOn}
        />
      </div>
      <div className={s.grid2}>
        <TextField
          label={`Cost (${currency})`}
          name="cost"
          inputMode="decimal"
          required
          defaultValue={text(position?.cost)}
          placeholder="250k"
          error={errors.cost}
        />
        <SelectField
          label="Currency"
          name="currency"
          value={currency}
          onChange={(e) => setCurrency(e.currentTarget.value)}
          options={CURRENCIES.map((c) => ({ value: c, label: c }))}
          error={errors.currency}
        />
      </div>
      {fx ? (
        <div className={s.grid2}>
          <TextField
            label={`FX rate, 1 ${currency} in ${vehicleCurrency}`}
            name="fxRate"
            inputMode="decimal"
            required
            defaultValue={position && position.fxRate !== 1 ? String(position.fxRate) : ""}
            placeholder="0.92"
            error={errors.fxRate}
          />
          <TextField
            label="FX date"
            name="fxDate"
            type="date"
            max={today}
            required
            defaultValue={position?.fxDate ?? ""}
            error={errors.fxDate}
          />
        </div>
      ) : null}
      <div className={s.grid2}>
        <TextField
          label="Ownership %"
          name="ownershipPct"
          inputMode="decimal"
          defaultValue={text(position?.ownershipPct)}
          placeholder="4.5"
          hint="Optional"
          error={errors.ownershipPct}
        />
        <TextField
          label="Shares"
          name="shares"
          inputMode="numeric"
          defaultValue={text(position?.shares)}
          hint="Optional"
          error={errors.shares}
        />
      </div>
      {isConvertible(instrument) ? (
        <fieldset className={s.fieldset}>
          <legend>{INSTRUMENT_LABEL[instrument]} terms</legend>
          <div className={s.grid2}>
            <TextField
              label={`Valuation cap (${currency})`}
              name="valuationCap"
              inputMode="decimal"
              defaultValue={text(position?.valuationCap)}
              placeholder="8m"
              hint="Optional"
              error={errors.valuationCap}
            />
            <TextField
              label="Discount %"
              name="discountPct"
              inputMode="decimal"
              defaultValue={text(position?.discountPct)}
              placeholder="20"
              hint="Optional"
              error={errors.discountPct}
            />
          </div>
          {instrument === "convertible" ? (
            <div className={s.grid2}>
              <TextField
                label="Interest % a year"
                name="interestPct"
                inputMode="decimal"
                defaultValue={text(position?.interestPct)}
                placeholder="6"
                hint="Simple interest"
                error={errors.interestPct}
              />
              <TextField
                label="Maturity"
                name="maturityOn"
                type="date"
                defaultValue={position?.maturityOn ?? ""}
                hint="Optional"
                error={errors.maturityOn}
              />
            </div>
          ) : null}
        </fieldset>
      ) : null}
      <TextAreaField
        label="Notes"
        name="notes"
        maxLength={2000}
        defaultValue={position?.notes ?? ""}
        hint="Optional"
        error={errors.notes}
      />
      {position ? null : (
        <Checkbox
          name="recordInvestment"
          defaultChecked
          label="Record the investment in the fund ledger (used for TVPI and IRR)"
        />
      )}
      <div className={s.formActions}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : position ? "Save position" : "Add position"}
        </Button>
      </div>
    </form>
  );
}

export function AddPositionButton({
  slug,
  vehicles,
  companies,
  defaultCompanyId,
  disabled,
  variant = "primary",
}: {
  slug: string;
  vehicles: VehicleOption[];
  companies: CompanyOption[];
  defaultCompanyId?: string;
  disabled: boolean;
  variant?: "primary" | "secondary";
}) {
  return (
    <DialogButton label="Add position" title="Add position" variant={variant} disabled={disabled}>
      {(close) => (
        <PositionForm
          slug={slug}
          vehicles={vehicles}
          companies={companies}
          position={null}
          defaultCompanyId={defaultCompanyId}
          onDone={close}
        />
      )}
    </DialogButton>
  );
}
