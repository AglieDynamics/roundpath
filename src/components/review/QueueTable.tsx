import Link from "next/link";
import { Pill } from "@/components/ui/Layout";
import ui from "@/components/ui/ui.module.css";
import { TIER_LABEL } from "@/lib/evaluate/tiers";
import { dateTime } from "@/lib/format";
import { consoleStateLabel, gateLabel, originLabel } from "@/lib/review/console";
import type { QueueOrder } from "@/lib/review/orders";
import { effectivePromise, openGate, slaStatus } from "@/lib/review/rules";
import { COMPANY_STAGE_LABEL } from "@/lib/taxonomy";
import { SlaPill } from "./SlaPill";
import r from "./review.module.css";

/** Orders with the review team, in the order given (earliest promise first). */
export function QueueTable({ orders, now }: { orders: readonly QueueOrder[]; now: Date }) {
  return (
    <div className={ui.tableWrap}>
      <table className={ui.table}>
        <caption className="visually-hidden">Premium orders in review, earliest promise first</caption>
        <thead>
          <tr>
            <th scope="col">Company</th>
            <th scope="col">Status</th>
            <th scope="col">Open gate</th>
            <th scope="col">Held by</th>
            <th scope="col">Promise</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => {
            const open = openGate(order.gates);
            const gate = order.gates.find((g) => g.gate === open);
            const sla = slaStatus(order.clock, now);
            const promise = effectivePromise(order.clock, now);
            const gateLate = gate?.dueAt != null && gate.dueAt < now;
            return (
              <tr key={order.id} className={sla === "late" ? r.rowLate : sla === "due_soon" ? r.rowDue : undefined}>
                <td>
                  <span className={r.company}>
                    <Link href={`/review/orders/${order.id}`}>{order.companyName}</Link>
                    <span className={r.sub}>
                      {COMPANY_STAGE_LABEL[order.stage]} · {TIER_LABEL[order.tier]}
                    </span>
                    {originLabel(order.customer) ? <span className={r.sub}>{originLabel(order.customer)}</span> : null}
                    {order.rereviewOfOrderId ? <Pill tone="accent">Re-review</Pill> : null}
                  </span>
                </td>
                <td>{consoleStateLabel(order.state, order.customer)}</td>
                <td>
                  {open ? (
                    <span className={r.cellStack}>
                      <span>{gateLabel(open)}</span>
                      {gate?.dueAt ? (
                        <span className={`${r.sub} num ${gateLate ? r.overdue : ""}`}>
                          {gateLate ? "Was due" : "Due"} {dateTime(gate.dueAt)}
                        </span>
                      ) : null}
                    </span>
                  ) : (
                    "All signed"
                  )}
                </td>
                <td>{gate?.assigneeName ?? <span className={r.unassigned}>Unassigned</span>}</td>
                <td>
                  <span className={r.cellStack}>
                    <SlaPill status={sla} />
                    {promise ? <span className={`${r.sub} num`}>{dateTime(promise)}</span> : null}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
