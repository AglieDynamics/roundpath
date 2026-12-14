import Link from "next/link";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { Pill } from "@/components/ui/Layout";
import ui from "@/components/ui/ui.module.css";
import { DASH, date, dateTime, moneyExact } from "@/lib/format";
import type { LpFlowRow } from "@/lib/lp/lps";
import { LP_FLOW_LABEL, lpFlowStatusLabel } from "@/lib/lp/rules";
import { FlowActions } from "./FlowActions";

/**
 * LP capital calls and distributions, newest first, one row per LP. Pending rows can be
 * settled, notified or deleted; settled rows only deleted.
 */
export function FlowTable({
  slug,
  rows,
  currency,
  canEdit,
  showLp,
  today,
  caption,
}: {
  slug: string;
  rows: LpFlowRow[];
  currency: (vehicleId: string) => string;
  canEdit: boolean;
  showLp: boolean;
  today: string;
  caption: string;
}) {
  return (
    <div className={ui.tableWrap}>
      <table className={ui.table}>
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Entry</th>
            <th scope="col" className={ui.num}>
              Amount
            </th>
            <th scope="col">Due</th>
            <th scope="col">Notice</th>
            <th scope="col">
              <span className="visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const settled = row.status === "settled";
            const overdue = !settled && row.dueDate != null && row.dueDate < today;
            const amountCurrency = currency(row.vehicleId);
            return (
              <tr key={row.id}>
                <td className="num">{date(row.flowDate)}</td>
                <td>
                  <div className={hs.cellMain}>
                    <span>
                      {LP_FLOW_LABEL[row.kind]}{" "}
                      <Pill tone={settled ? "ok" : overdue ? "danger" : "warn"}>
                        {overdue ? "Overdue" : lpFlowStatusLabel(row.kind, row.status)}
                      </Pill>
                    </span>
                    {showLp ? (
                      <Link href={`/w/${slug}/portfolio/lps/${row.lpId}`} className={hs.sub}>
                        {row.lpName}
                      </Link>
                    ) : null}
                    {row.note ? <span className={hs.sub}>{row.note}</span> : null}
                  </div>
                </td>
                <td className={ui.num}>{moneyExact(row.amount, amountCurrency)}</td>
                <td className="num">{settled ? DASH : date(row.dueDate)}</td>
                <td className={hs.sub}>{row.noticeSentAt ? `Sent ${dateTime(row.noticeSentAt)}` : "Not sent"}</td>
                <td className={hs.actionsCell}>
                  <FlowActions
                    slug={slug}
                    disabled={!canEdit}
                    flow={{
                      id: row.id,
                      kind: row.kind,
                      settled,
                      amount: row.amount,
                      currency: amountCurrency,
                      lpName: row.lpName,
                      noticeSentAt: row.noticeSentAt,
                    }}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
