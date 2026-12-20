"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { recordFlowsAction } from "@/app/(app)/w/[slug]/portfolio/lps/actions";
import { useActionForm } from "@/components/portfolio/positions/use-action-form";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Checkbox, SelectField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import ui from "@/components/ui/ui.module.css";
import { moneyExact, parseAmount } from "@/lib/format";
import { allocateProRata, totalCents, type LpFlowKind } from "@/lib/lp/capital-account";
import { LP_FLOW_LABEL } from "@/lib/lp/rules";
import s from "./lp.module.css";

export type FlowFormLp = { lpId: string; name: string; commitment: number; paidIn: number; callable: number };
export type FlowFormVehicle = { id: string; name: string; currency: string; lps: FlowFormLp[] };

const COPY: Record<LpFlowKind, { basis: string; settled: string; pendingDate: string; settledDate: string; due: string; submit: string }> = {
  capital_call: {
    basis: "Split pro rata to commitments",
    settled: "Already received: record it as paid in",
    pendingDate: "Notice date",
    settledDate: "Date received",
    due: "Due by",
    submit: "Record capital call",
  },
  distribution: {
    basis: "Split pro rata to paid-in capital",
    settled: "Already paid: record it as distributed",
    pendingDate: "Notice date",
    settledDate: "Date paid",
    due: "Payment date",
    submit: "Record distribution",
  },
};

/**
 * Records a capital call or distribution across LPs: enter a total and split it pro rata (or
 * type each LP's amount), then save one ledger row per LP. Only LPs with an amount are saved.
 * With a single LP there is nothing to split, so its amount is the only one asked for.
 */
export function FlowForm({
  slug,
  kind,
  vehicles,
  defaultVehicleId,
  onlyLpId,
  today,
  defaultDue,
}: {
  slug: string;
  kind: LpFlowKind;
  vehicles: FlowFormVehicle[];
  defaultVehicleId: string;
  onlyLpId: string | null;
  today: string;
  defaultDue: string;
}) {
  const router = useRouter();
  const { pending, failure, errors, run } = useActionForm();
  const [vehicleId, setVehicleId] = useState(defaultVehicleId);
  const [total, setTotal] = useState("");
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [settled, setSettled] = useState(false);
  const [sendNotices, setSendNotices] = useState(true);
  const [flowDate, setFlowDate] = useState(today);
  const [dueDate, setDueDate] = useState(defaultDue);
  const [note, setNote] = useState("");
  const [splitError, setSplitError] = useState<string | null>(null);

  const vehicle = vehicles.find((v) => v.id === vehicleId) ?? vehicles[0]!;
  const lps = onlyLpId ? vehicle.lps.filter((lp) => lp.lpId === onlyLpId) : vehicle.lps;
  const copy = COPY[kind];
  const amountOf = (lpId: string) => parseAmount(amounts[lpId] ?? "") ?? 0;
  const splits = lps.length > 1;
  const entered = totalCents(lps.map((lp) => Math.max(0, amountOf(lp.lpId))));
  const target = splits ? parseAmount(total) : null;
  const mismatch = target != null && target > 0 && Math.round(target * 100) !== Math.round(entered * 100);
  const usesPaidIn = kind === "distribution" && lps.some((lp) => lp.paidIn > 0);
  const choosesVehicle = vehicles.length > 1 && !onlyLpId;

  const split = () => {
    setSplitError(null);
    if (target == null || target <= 0) {
      setSplitError("Enter the total to split first.");
      return;
    }
    // Calls follow commitments; distributions follow paid-in capital, or commitments before anyone has paid in.
    const parts = allocateProRata(
      target,
      lps.map((lp) => ({ id: lp.lpId, weight: usesPaidIn ? lp.paidIn : lp.commitment })),
    );
    if (!parts) {
      setSplitError("None of these LPs has a commitment to split by.");
      return;
    }
    setAmounts(Object.fromEntries(parts.map((p) => [p.id, p.amount.toFixed(2)])));
  };

  if (lps.length === 0) {
    return (
      <Alert tone="warn" title={`No LP has a commitment to ${vehicle.name}`}>
        Add commitments on the LPs page first: {kind === "capital_call" ? "calls" : "distributions"} are recorded against them.
      </Alert>
    );
  }

  return (
    <form
      className={hs.form}
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            recordFlowsAction(slug, {
              vehicleId: vehicle.id,
              kind,
              settled,
              flowDate,
              dueDate: settled ? "" : dueDate,
              note,
              sendNotices: sendNotices && !settled,
              allocations: lps.map((lp) => ({ lpId: lp.lpId, amount: amounts[lp.lpId] ?? "" })),
            }),
          () => router.push(`/w/${slug}/portfolio/lps?vehicle=${vehicle.id}`),
        );
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      {choosesVehicle || splits ? (
        <div className={hs.grid2}>
          {choosesVehicle ? (
            <SelectField
              label="Vehicle"
              name="vehicleId"
              value={vehicle.id}
              onChange={(e) => {
                setVehicleId(e.currentTarget.value);
                setAmounts({});
                setTotal("");
              }}
              options={vehicles.map((v) => ({ value: v.id, label: `${v.name} (${v.currency})` }))}
              error={errors.vehicleId}
            />
          ) : null}
          {splits ? (
            <TextField
              label={`Total (${vehicle.currency})`}
              name="total"
              inputMode="decimal"
              placeholder="250k"
              value={total}
              onChange={(e) => setTotal(e.currentTarget.value)}
              hint={`${copy.basis}${kind === "distribution" && !usesPaidIn ? " (commitments until someone has paid in)" : ""}, or type each amount below.`}
            />
          ) : null}
        </div>
      ) : null}
      {splits ? (
        <div className={hs.formActions}>
          <Button variant="secondary" onClick={split}>
            Split across {lps.length} LPs
          </Button>
        </div>
      ) : null}
      {splitError ? <Alert tone="warn">{splitError}</Alert> : null}
      {errors.allocations ? <Alert tone="error">{errors.allocations}</Alert> : null}

      <div className={ui.tableWrap}>
        <table className={`${ui.table} ${s.allocation} ${s.rowHeads}`}>
          <caption className="visually-hidden">Amount per LP</caption>
          <thead>
            <tr>
              <th scope="col">LP</th>
              <th scope="col" className={ui.num}>
                {kind === "capital_call" ? "Commitment" : "Paid in"}
              </th>
              {kind === "capital_call" ? (
                <th scope="col" className={ui.num}>
                  Left to call
                </th>
              ) : null}
              <th scope="col" className={ui.num}>
                Amount
              </th>
            </tr>
          </thead>
          <tbody>
            {lps.map((lp, index) => {
              const error = errors[`allocations.${index}.amount`] ?? errors[`allocations.${index}.lpId`];
              const inputId = `amount-${lp.lpId}`;
              return (
                <tr key={lp.lpId}>
                  <th scope="row">
                    <label htmlFor={inputId}>{lp.name}</label>
                  </th>
                  <td className={ui.num}>{moneyExact(kind === "capital_call" ? lp.commitment : lp.paidIn, vehicle.currency)}</td>
                  {kind === "capital_call" ? <td className={ui.num}>{moneyExact(lp.callable, vehicle.currency)}</td> : null}
                  <td className={ui.num}>
                    <input
                      id={inputId}
                      className={ui.control}
                      inputMode="decimal"
                      placeholder="0"
                      value={amounts[lp.lpId] ?? ""}
                      onChange={(e) => {
                        const value = e.currentTarget.value;
                        setAmounts((current) => ({ ...current, [lp.lpId]: value }));
                      }}
                      aria-invalid={error ? true : undefined}
                      aria-describedby={error ? `${inputId}-error` : undefined}
                    />
                    {error ? (
                      <span id={`${inputId}-error`} className={ui.error}>
                        {error}
                      </span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className={s.totals}>
            <tr>
              <th scope="row">Total</th>
              <td colSpan={kind === "capital_call" ? 2 : 1} />
              <td className={ui.num}>
                <span aria-live="polite">{moneyExact(entered, vehicle.currency)}</span>
                {mismatch ? <span className={`${ui.hint} ${s.mismatch}`}> · not {moneyExact(target, vehicle.currency)}</span> : null}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      <Checkbox label={copy.settled} checked={settled} onChange={(e) => setSettled(e.currentTarget.checked)} />
      <div className={hs.grid2}>
        <TextField
          label={settled ? copy.settledDate : copy.pendingDate}
          name="flowDate"
          type="date"
          required
          max={today}
          value={flowDate}
          onChange={(e) => setFlowDate(e.currentTarget.value)}
          error={errors.flowDate}
        />
        {settled ? null : (
          <TextField
            label={copy.due}
            name="dueDate"
            type="date"
            required
            min={flowDate}
            value={dueDate}
            onChange={(e) => setDueDate(e.currentTarget.value)}
            error={errors.dueDate}
          />
        )}
      </div>
      <TextField
        label="Note"
        name="note"
        maxLength={300}
        value={note}
        onChange={(e) => setNote(e.currentTarget.value)}
        hint={kind === "capital_call" ? "Optional, e.g. what the call is for. It appears in the notice." : "Optional, e.g. proceeds from an exit. It appears in the notice."}
        error={errors.note}
      />
      {settled ? null : (
        <Checkbox
          label={`Email each LP their ${LP_FLOW_LABEL[kind].toLowerCase()} notice now`}
          checked={sendNotices}
          onChange={(e) => setSendNotices(e.currentTarget.checked)}
        />
      )}
      <div className={hs.formActions}>
        <ButtonLink href={`/w/${slug}/portfolio/lps?vehicle=${vehicle.id}`} variant="secondary">
          Cancel
        </ButtonLink>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : copy.submit}
        </Button>
      </div>
    </form>
  );
}
