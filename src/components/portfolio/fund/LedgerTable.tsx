import hs from "@/components/portfolio/positions/holdings.module.css";
import { Pill } from "@/components/ui/Layout";
import ui from "@/components/ui/ui.module.css";
import { date, moneyExact } from "@/lib/format";
import type { LedgerRow } from "@/lib/portfolio/cash-flows";
import {
  CASH_FLOW_DIRECTION,
  CASH_FLOW_KIND_LABEL,
  CASH_FLOW_STATUS_LABEL,
  isLedgerKind,
} from "@/lib/portfolio/cash-flows-rules";
import { INSTRUMENT_LABEL } from "@/lib/portfolio/positions-rules";
import { LedgerEntryActions, type PositionChoice } from "./CashFlowDialogs";
import s from "./fund.module.css";

/**
 * The vehicle's cash flow ledger, newest first. Vehicle-level entries (investments, proceeds,
 * fees, expenses) are edited here; LP capital calls and distributions are shown read-only.
 */
export function LedgerTable({
  rows,
  context,
  canEdit,
}: {
  rows: LedgerRow[];
  context: { slug: string; vehicleId: string; currency: string; positions: PositionChoice[] };
  canEdit: boolean;
}) {
  return (
    <div className={ui.tableWrap}>
      <table className={ui.table}>
        <caption className="visually-hidden">Cash flow ledger</caption>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Entry</th>
            <th scope="col" className={ui.num}>
              Paid out
            </th>
            <th scope="col" className={ui.num}>
              Received
            </th>
            <th scope="col">
              <span className="visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const label = CASH_FLOW_KIND_LABEL[row.kind];
            const detail = [
              row.position ? `${row.position.companyName} · ${INSTRUMENT_LABEL[row.position.instrument]}` : null,
              row.lpName,
              row.note,
            ]
              .filter(Boolean)
              .join(" · ");
            const out = CASH_FLOW_DIRECTION[row.kind] === "out";
            const amount = moneyExact(row.amount, context.currency);
            return (
              <tr key={row.id}>
                <td className="num">{date(row.flowDate)}</td>
                <td>
                  <div className={hs.cellMain}>
                    <span>
                      {label} {row.status !== "settled" ? <Pill tone="warn">{CASH_FLOW_STATUS_LABEL[row.status]}</Pill> : null}
                    </span>
                    {detail ? <span className={hs.sub}>{detail}</span> : null}
                  </div>
                </td>
                <td className={ui.num}>{out ? amount : ""}</td>
                <td className={`${ui.num} ${s.in}`}>{out ? "" : amount}</td>
                <td className={hs.actionsCell}>
                  {isLedgerKind(row.kind) ? (
                    <LedgerEntryActions
                      context={context}
                      disabled={!canEdit}
                      name={`${label.toLowerCase()} on ${date(row.flowDate)}`}
                      entry={{
                        id: row.id,
                        kind: row.kind,
                        flowDate: row.flowDate,
                        amount: row.amount,
                        positionId: row.positionId,
                        note: row.note,
                      }}
                    />
                  ) : (
                    <span className={hs.sub}>LP reporting</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
