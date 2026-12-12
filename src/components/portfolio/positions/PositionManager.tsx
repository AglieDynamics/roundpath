"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Pill } from "@/components/ui/Layout";
import { DASH, date, moneyExact, percent, integer } from "@/lib/format";
import { fxRateLabel, needsFx, toVehicleCurrency } from "@/lib/portfolio/fx";
import { INSTRUMENT_LABEL, MARK_METHOD_LABEL, POSITION_STATUS_LABEL, isConvertible } from "@/lib/portfolio/positions-rules";
import type { PositionRow } from "@/lib/portfolio/positions";
import { ConvertForm, DeletePositionForm, ExitForm, MarkForm, WriteOffForm } from "./PositionActionForms";
import { PositionForm, type CompanyOption, type VehicleOption } from "./PositionForm";
import { STATUS_TONE } from "./position-display";
import s from "./holdings.module.css";

type Mode = "overview" | "edit" | "mark" | "convert" | "exit" | "write_off" | "delete";

const TITLE: Record<Exclude<Mode, "overview">, string> = {
  edit: "Edit position",
  mark: "Add mark",
  convert: "Convert on a priced round",
  exit: "Record exit",
  write_off: "Write off",
  delete: "Delete position",
};

function Facts({ position }: { position: PositionRow }) {
  const fx = needsFx(position.currency, position.vehicleCurrency);
  const facts: [string, string][] = [
    ["Vehicle", position.vehicleName],
    ["Invested", date(position.investedOn)],
    ["Cost", moneyExact(position.cost, position.currency)],
    ...(fx
      ? ([
          [
            `Cost in ${position.vehicleCurrency}`,
            moneyExact(toVehicleCurrency(position.cost, position.fxRate), position.vehicleCurrency),
          ],
          ["FX rate", `${fxRateLabel(position.fxRate)} on ${date(position.fxDate)}`],
        ] as [string, string][])
      : []),
    ["Ownership", percent(position.ownershipPct, { digits: 2 })],
    ["Shares", integer(position.shares)],
  ];
  if (isConvertible(position.instrument)) {
    facts.push(["Valuation cap", position.valuationCap != null ? moneyExact(position.valuationCap, position.currency) : DASH]);
    facts.push(["Discount", percent(position.discountPct)]);
    if (position.instrument === "convertible") {
      facts.push(["Interest", position.interestPct != null ? `${percent(position.interestPct)} a year` : DASH]);
      facts.push(["Maturity", date(position.maturityOn)]);
    }
  }
  if (position.convertedOn) facts.push(["Converted on", date(position.convertedOn)]);
  return (
    <dl className={s.facts}>
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Every mark, newest first, each with its method, FX and who recorded it. */
export function MarkHistoryList({ position }: { position: PositionRow }) {
  if (position.marks.length === 0) {
    return <p className={s.muted}>No marks yet: the position is held at cost.</p>;
  }
  const fx = needsFx(position.currency, position.vehicleCurrency);
  return (
    <ol className={s.history} reversed>
      {[...position.marks].reverse().map((mark) => (
        <li key={mark.id}>
          <span>
            <b>{mark.method === "exited" ? "Realised" : moneyExact(mark.value, position.currency)}</b>
            <span className={s.sub}>
              {" · "}
              {MARK_METHOD_LABEL[mark.method]}
              {fx && mark.method !== "exited"
                ? ` · ${moneyExact(toVehicleCurrency(mark.value, mark.fxRate), position.vehicleCurrency)} at ${fxRateLabel(mark.fxRate)}`
                : ""}
            </span>
          </span>
          <span className={`${s.sub} num`}>{date(mark.markedOn)}</span>
          {mark.note || mark.createdByName ? (
            <span className={s.sub}>
              {[mark.note, mark.createdByName ? `Recorded by ${mark.createdByName}` : null].filter(Boolean).join(" · ")}
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

/**
 * Opens one position: its facts and mark history, and (for members with full access) every
 * change: edit, add mark, convert, exit, write off or delete.
 */
export function PositionManager({
  slug,
  position,
  vehicles,
  companies,
  canEdit,
}: {
  slug: string;
  position: PositionRow;
  vehicles: VehicleOption[];
  companies: CompanyOption[];
  canEdit: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("overview");
  const close = () => {
    setOpen(false);
    setMode("overview");
  };
  const back = () => setMode("overview");
  const active = position.status === "active";
  const deletable = position.marks.length === 0 && position.status !== "converted" && !position.convertedFromId;
  const title = `${position.companyName} · ${INSTRUMENT_LABEL[position.instrument]}`;
  const formProps = { slug, position, onDone: close, onBack: back };

  return (
    <>
      <Button size="small" variant="secondary" onClick={() => setOpen(true)} aria-label={`Open ${title}`}>
        Open
      </Button>
      <Dialog open={open} onClose={close} title={mode === "overview" ? title : `${TITLE[mode]}: ${position.companyName}`}>
        {mode === "overview" ? (
          <>
            <div>
              <Pill tone={STATUS_TONE[position.status]}>{POSITION_STATUS_LABEL[position.status]}</Pill>
            </div>
            <Facts position={position} />
            {position.notes ? <p className={s.sub}>{position.notes}</p> : null}
            <section className={s.section} aria-labelledby={`marks-${position.id}`}>
              <h3 id={`marks-${position.id}`}>Mark history</h3>
              <MarkHistoryList position={position} />
            </section>
            {canEdit ? (
              <div className={s.formActions}>
                {deletable ? (
                  <Button variant="danger" size="small" onClick={() => setMode("delete")}>
                    Delete
                  </Button>
                ) : null}
                {active ? (
                  <>
                    <Button variant="danger" size="small" onClick={() => setMode("write_off")}>
                      Write off
                    </Button>
                    <Button variant="secondary" size="small" onClick={() => setMode("exit")}>
                      Record exit
                    </Button>
                    {isConvertible(position.instrument) ? (
                      <Button variant="secondary" size="small" onClick={() => setMode("convert")}>
                        Convert
                      </Button>
                    ) : null}
                  </>
                ) : null}
                <Button variant="secondary" size="small" onClick={() => setMode("edit")}>
                  Edit
                </Button>
                {active ? (
                  <Button size="small" onClick={() => setMode("mark")}>
                    Add mark
                  </Button>
                ) : null}
              </div>
            ) : null}
          </>
        ) : mode === "edit" ? (
          <PositionForm
            slug={slug}
            vehicles={vehicles}
            companies={companies}
            position={{ ...position, instrumentLocked: position.status === "converted" || position.convertedFromId != null }}
            onDone={close}
          />
        ) : mode === "mark" ? (
          <MarkForm {...formProps} />
        ) : mode === "convert" ? (
          <ConvertForm {...formProps} />
        ) : mode === "exit" ? (
          <ExitForm {...formProps} />
        ) : mode === "write_off" ? (
          <WriteOffForm {...formProps} />
        ) : (
          <DeletePositionForm {...formProps} />
        )}
      </Dialog>
    </>
  );
}
