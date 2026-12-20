"use client";

import { useState } from "react";
import {
  addMarkAction,
  convertPositionAction,
  deletePositionAction,
  exitPositionAction,
  writeOffPositionAction,
} from "@/app/(app)/w/[slug]/portfolio/positions/actions";
import { Button } from "@/components/ui/Button";
import { SelectField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import ui from "@/components/ui/ui.module.css";
import { integer, isoDate, moneyExact, parseAmount, percent } from "@/lib/format";
import { CONVERSION_BASIS_LABEL, convertAtPricedRound, sharePrice } from "@/lib/portfolio/conversion";
import { needsFx } from "@/lib/portfolio/fx";
import { MANUAL_MARK_METHODS, MARK_METHOD_LABEL, isConvertible } from "@/lib/portfolio/positions-rules";
import type { PositionRow } from "@/lib/portfolio/positions";
import { field, useActionForm } from "./use-action-form";
import s from "./holdings.module.css";

type FormProps = { slug: string; position: PositionRow; onDone: () => void; onBack: () => void };

function Actions({
  pending,
  label,
  pendingLabel,
  onBack,
  tone = "primary",
}: {
  pending: boolean;
  label: string;
  pendingLabel: string;
  onBack: () => void;
  tone?: "primary" | "danger";
}) {
  return (
    <div className={s.formActions}>
      <Button variant="secondary" onClick={onBack}>
        Back
      </Button>
      <Button type="submit" variant={tone} disabled={pending} aria-busy={pending}>
        {pending ? pendingLabel : label}
      </Button>
    </div>
  );
}

function FxFields({ position, errors, hint }: { position: PositionRow; errors: Record<string, string>; hint: string }) {
  if (!needsFx(position.currency, position.vehicleCurrency)) return null;
  return (
    <div className={s.grid2}>
      <TextField
        label={`FX rate, 1 ${position.currency} in ${position.vehicleCurrency}`}
        name="fxRate"
        inputMode="decimal"
        required
        placeholder={String(position.fxRate)}
        hint={hint}
        error={errors.fxRate}
      />
      <TextField label="FX date" name="fxDate" type="date" max={isoDate(new Date())} required error={errors.fxDate} />
    </div>
  );
}

/** Appends a mark; the history keeps every earlier one. */
export function MarkForm({ slug, position, onDone, onBack }: FormProps) {
  const { pending, failure, errors, run } = useActionForm();
  return (
    <form
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        run(
          () =>
            addMarkAction(slug, {
              positionId: position.id,
              markedOn: field(data, "markedOn"),
              value: field(data, "value"),
              method: field(data, "method"),
              fxRate: field(data, "fxRate"),
              fxDate: field(data, "fxDate"),
              note: field(data, "note"),
            }),
          onDone,
        );
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      <p className={s.sub}>Marks are added to the history, never overwritten. The latest one is the position’s value.</p>
      <div className={s.grid2}>
        <TextField
          label="Marked on"
          name="markedOn"
          type="date"
          min={position.investedOn}
          max={isoDate(new Date())}
          required
          error={errors.markedOn}
        />
        <TextField
          label={`Value of the holding (${position.currency})`}
          name="value"
          inputMode="decimal"
          required
          placeholder="1.2m"
          error={errors.value}
        />
      </div>
      <SelectField
        label="Method"
        name="method"
        defaultValue="last_priced_round"
        options={MANUAL_MARK_METHODS.map((m) => ({ value: m, label: MARK_METHOD_LABEL[m] }))}
        error={errors.method}
      />
      <FxFields position={position} errors={errors} hint="On the mark date." />
      <TextField
        label="Note"
        name="note"
        maxLength={500}
        hint="Optional, e.g. the round or the multiple used"
        error={errors.note}
      />
      <Actions pending={pending} label="Add mark" pendingLabel="Adding…" onBack={onBack} />
    </form>
  );
}

/** Converts a SAFE or note on a priced round, previewing the cap-or-discount maths as you type. */
export function ConvertForm({ slug, position, onDone, onBack }: FormProps) {
  const { pending, failure, errors, run } = useActionForm();
  const [basis, setBasis] = useState<"price" | "shares">("price");
  const [terms, setTerms] = useState({ convertedOn: "", preMoney: "", newMoney: "", price: "", shares: "" });
  const set = (key: keyof typeof terms) => (e: { currentTarget: { value: string } }) =>
    setTerms((t) => ({ ...t, [key]: e.currentTarget.value }));

  const preMoney = parseAmount(terms.preMoney);
  const newMoney = parseAmount(terms.newMoney);
  const priceValue = parseAmount(basis === "price" ? terms.price : terms.shares);
  const preview =
    isConvertible(position.instrument) && preMoney != null && newMoney != null && priceValue != null && terms.convertedOn
      ? convertAtPricedRound(
          {
            instrument: position.instrument,
            principal: position.cost,
            valuationCap: position.valuationCap,
            discountPct: position.discountPct,
            interestPct: position.interestPct,
            investedOn: position.investedOn,
          },
          {
            convertedOn: terms.convertedOn,
            preMoneyValuation: preMoney,
            newMoney,
            price: basis === "price" ? { basis, pricePerShare: priceValue } : { basis, preMoneyShares: priceValue },
          },
        )
      : null;
  const ccy = position.currency;

  return (
    <form
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        run(
          () =>
            convertPositionAction(slug, {
              positionId: position.id,
              convertedOn: terms.convertedOn,
              preMoneyValuation: terms.preMoney,
              newMoney: terms.newMoney,
              price: basis === "price" ? { basis, pricePerShare: terms.price } : { basis, preMoneyShares: terms.shares },
              fxRate: field(data, "fxRate"),
              fxDate: field(data, "fxDate"),
              note: field(data, "note"),
            }),
          onDone,
        );
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      <p className={s.sub}>
        Creates an equity position with the same cost, linked to this {position.instrument === "safe" ? "SAFE" : "note"}, and
        marks it at the round price. This one is kept as converted.
      </p>
      <div className={s.grid2}>
        <TextField
          label="Round closed on"
          name="convertedOn"
          type="date"
          min={position.investedOn}
          max={isoDate(new Date())}
          required
          value={terms.convertedOn}
          onChange={set("convertedOn")}
          error={errors.convertedOn}
        />
        <TextField
          label={`Pre-money valuation (${ccy})`}
          name="preMoneyValuation"
          inputMode="decimal"
          required
          placeholder="12m"
          value={terms.preMoney}
          onChange={set("preMoney")}
          error={errors.preMoneyValuation}
        />
      </div>
      <TextField
        label={`New money raised (${ccy})`}
        name="newMoney"
        inputMode="decimal"
        required
        placeholder="3m"
        hint="The round size, not counting SAFEs and notes that convert."
        value={terms.newMoney}
        onChange={set("newMoney")}
        error={errors.newMoney}
      />
      <fieldset className={s.fieldset}>
        <legend>Price per share</legend>
        <div className={s.choice}>
          <label className={ui.check}>
            <input type="radio" name="basis" checked={basis === "price"} onChange={() => setBasis("price")} />I know the price per
            share
          </label>
          <label className={ui.check}>
            <input type="radio" name="basis" checked={basis === "shares"} onChange={() => setBasis("shares")} />
            Work it out from pre-money shares
          </label>
        </div>
        {basis === "price" ? (
          <TextField
            label={`Price per share (${ccy})`}
            name="pricePerShare"
            inputMode="decimal"
            required
            placeholder="1.25"
            value={terms.price}
            onChange={set("price")}
            error={errors["price.pricePerShare"]}
          />
        ) : (
          <TextField
            label="Pre-money fully diluted shares"
            name="preMoneyShares"
            inputMode="numeric"
            required
            placeholder="9,600,000"
            value={terms.shares}
            onChange={set("shares")}
            error={errors["price.preMoneyShares"]}
          />
        )}
      </fieldset>
      <FxFields position={position} errors={errors} hint="For the mark at the round price." />
      <TextField label="Note" name="note" maxLength={500} hint="Optional, e.g. the round name" error={errors.note} />

      <section className={s.calc} aria-live="polite" aria-labelledby={`convert-${position.id}`}>
        <h3 id={`convert-${position.id}`}>Conversion</h3>
        {preview == null ? (
          <p className={s.muted}>Enter the round to see the conversion.</p>
        ) : !preview.ok ? (
          <p>{preview.error}</p>
        ) : (
          <dl className={s.facts}>
            <div>
              <dt>Converts at</dt>
              <dd>
                {sharePrice(preview.conversion.conversionPrice, ccy)} ({CONVERSION_BASIS_LABEL[preview.conversion.basis].toLowerCase()})
              </dd>
            </div>
            <div>
              <dt>Round price</dt>
              <dd>{sharePrice(preview.conversion.roundPrice, ccy)}</dd>
            </div>
            {preview.conversion.accruedInterest > 0 ? (
              <div>
                <dt>Interest accrued</dt>
                <dd>{moneyExact(preview.conversion.accruedInterest, ccy)}</dd>
              </div>
            ) : null}
            <div>
              <dt>Shares</dt>
              <dd>{integer(preview.conversion.shares)}</dd>
            </div>
            <div>
              <dt>Ownership after the round</dt>
              <dd>{percent(preview.conversion.ownershipPct, { digits: 2 })}</dd>
            </div>
            <div>
              <dt>Value at the round price</dt>
              <dd>{moneyExact(preview.conversion.valueAtRoundPrice, ccy)}</dd>
            </div>
          </dl>
        )}
      </section>
      <Actions pending={pending} label="Convert" pendingLabel="Converting…" onBack={onBack} />
    </form>
  );
}

/** Closes the position as exited and records the proceeds in the ledger. */
export function ExitForm({ slug, position, onDone, onBack }: FormProps) {
  const { pending, failure, errors, run } = useActionForm();
  return (
    <form
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        run(
          () =>
            exitPositionAction(slug, {
              positionId: position.id,
              exitedOn: field(data, "exitedOn"),
              proceeds: field(data, "proceeds"),
              note: field(data, "note"),
            }),
          onDone,
        );
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      <p className={s.sub}>The position closes with a final “exited” mark, and the proceeds go into the fund ledger.</p>
      <div className={s.grid2}>
        <TextField
          label="Exited on"
          name="exitedOn"
          type="date"
          min={position.investedOn}
          max={isoDate(new Date())}
          required
          error={errors.exitedOn}
        />
        <TextField
          label={`Proceeds received (${position.vehicleCurrency})`}
          name="proceeds"
          inputMode="decimal"
          required
          placeholder="2.4m"
          error={errors.proceeds}
        />
      </div>
      <TextField label="Note" name="note" maxLength={500} hint="Optional, e.g. the buyer" error={errors.note} />
      <Actions pending={pending} label="Record exit" pendingLabel="Saving…" onBack={onBack} />
    </form>
  );
}

export function WriteOffForm({ slug, position, onDone, onBack }: FormProps) {
  const { pending, failure, errors, run } = useActionForm();
  return (
    <form
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        run(
          () =>
            writeOffPositionAction(slug, {
              positionId: position.id,
              writtenOffOn: field(data, "writtenOffOn"),
              note: field(data, "note"),
            }),
          onDone,
        );
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      <p className={s.sub}>The position closes with a final mark at zero. Its history stays.</p>
      <TextField
        label="Written off on"
        name="writtenOffOn"
        type="date"
        min={position.investedOn}
        max={isoDate(new Date())}
        required
        error={errors.writtenOffOn}
      />
      <TextField label="Note" name="note" maxLength={500} hint="Optional, e.g. wound down" error={errors.note} />
      <Actions pending={pending} label="Write off" pendingLabel="Saving…" onBack={onBack} tone="danger" />
    </form>
  );
}

export function DeletePositionForm({ slug, position, onDone, onBack }: FormProps) {
  const { pending, failure, run } = useActionForm();
  return (
    <form
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        run(() => deletePositionAction(slug, position.id), onDone);
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      <p>
        Delete this position and its ledger entries? Use this for a position added by mistake. To close a real holding, exit it or
        write it off instead.
      </p>
      <Actions pending={pending} label="Delete position" pendingLabel="Deleting…" onBack={onBack} tone="danger" />
    </form>
  );
}
