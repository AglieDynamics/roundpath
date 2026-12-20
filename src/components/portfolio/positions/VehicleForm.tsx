"use client";

import { createVehicleAction, updateVehicleAction } from "@/app/(app)/w/[slug]/portfolio/positions/actions";
import { Button } from "@/components/ui/Button";
import { SelectField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import { VEHICLE_KINDS, VEHICLE_KIND_LABEL, type VehicleKind } from "@/lib/portfolio/positions-rules";
import { CURRENCIES } from "@/lib/taxonomy";
import { DialogButton } from "./DialogButton";
import { field, useActionForm } from "./use-action-form";
import s from "./holdings.module.css";

export type VehicleFormValues = {
  id: string;
  name: string;
  kind: VehicleKind;
  currency: string;
  vintage: number | null;
  targetSize: number | null;
  managementFeePct: number | null;
  carryPct: number | null;
  hurdlePct: number | null;
  /** Holds positions or ledger entries, so its currency is fixed. */
  inUse: boolean;
};

const text = (v: number | null) => (v == null ? "" : String(v));

function VehicleForm({ slug, vehicle, onDone }: { slug: string; vehicle: VehicleFormValues | null; onDone: () => void }) {
  const { pending, failure, errors, run } = useActionForm();

  return (
    <form
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const input = {
          name: field(data, "name"),
          kind: field(data, "kind"),
          currency: field(data, "currency"),
          vintage: field(data, "vintage"),
          targetSize: field(data, "targetSize"),
          managementFeePct: field(data, "managementFeePct"),
          carryPct: field(data, "carryPct"),
          hurdlePct: field(data, "hurdlePct"),
        };
        run<unknown>(() => (vehicle ? updateVehicleAction(slug, vehicle.id, input) : createVehicleAction(slug, input)), onDone);
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      <TextField
        label="Name"
        name="name"
        required
        maxLength={120}
        defaultValue={vehicle?.name}
        placeholder="Fund I"
        error={errors.name}
      />
      <div className={s.grid2}>
        <SelectField
          label="Kind"
          name="kind"
          defaultValue={vehicle?.kind ?? "fund"}
          options={VEHICLE_KINDS.map((k) => ({ value: k, label: VEHICLE_KIND_LABEL[k] }))}
          error={errors.kind}
        />
        <SelectField
          label="Currency"
          name="currency"
          defaultValue={vehicle?.currency ?? "EUR"}
          options={CURRENCIES.map((c) => ({ value: c, label: c }))}
          disabled={vehicle?.inUse}
          hint={vehicle?.inUse ? "Fixed once it holds positions or ledger entries." : "Metrics and the ledger use this currency."}
          error={errors.currency}
        />
      </div>
      {vehicle?.inUse ? <input type="hidden" name="currency" value={vehicle.currency} /> : null}
      <div className={s.grid2}>
        <TextField
          label="Vintage"
          name="vintage"
          inputMode="numeric"
          defaultValue={text(vehicle?.vintage ?? null)}
          placeholder="2026"
          hint="Optional"
          error={errors.vintage}
        />
        <TextField
          label="Target size"
          name="targetSize"
          inputMode="decimal"
          defaultValue={text(vehicle?.targetSize ?? null)}
          placeholder="25m"
          hint="Optional"
          error={errors.targetSize}
        />
      </div>
      <fieldset className={s.fieldset}>
        <legend>Terms (optional)</legend>
        <div className={s.grid2}>
          <TextField
            label="Management fee %"
            name="managementFeePct"
            inputMode="decimal"
            defaultValue={text(vehicle?.managementFeePct ?? null)}
            placeholder="2"
            error={errors.managementFeePct}
          />
          <TextField
            label="Carry %"
            name="carryPct"
            inputMode="decimal"
            defaultValue={text(vehicle?.carryPct ?? null)}
            placeholder="20"
            error={errors.carryPct}
          />
        </div>
        <TextField
          label="Hurdle %"
          name="hurdlePct"
          inputMode="decimal"
          defaultValue={text(vehicle?.hurdlePct ?? null)}
          placeholder="8"
          error={errors.hurdlePct}
        />
      </fieldset>
      <div className={s.formActions}>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : vehicle ? "Save vehicle" : "Add vehicle"}
        </Button>
      </div>
    </form>
  );
}

export function NewVehicleButton({
  slug,
  disabled,
  variant = "secondary",
}: {
  slug: string;
  disabled: boolean;
  variant?: "primary" | "secondary";
}) {
  return (
    <DialogButton label="New vehicle" title="New vehicle" variant={variant} disabled={disabled}>
      {(close) => <VehicleForm slug={slug} vehicle={null} onDone={close} />}
    </DialogButton>
  );
}

export function EditVehicleButton({ slug, vehicle, disabled }: { slug: string; vehicle: VehicleFormValues; disabled: boolean }) {
  return (
    <DialogButton
      label="Edit"
      title={`Edit ${vehicle.name}`}
      size="small"
      variant="ghost"
      disabled={disabled}
      accessibleName={`Edit ${vehicle.name}`}
    >
      {(close) => <VehicleForm slug={slug} vehicle={vehicle} onDone={close} />}
    </DialogButton>
  );
}
