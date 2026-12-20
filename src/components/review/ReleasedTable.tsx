import Link from "next/link";
import { Pill } from "@/components/ui/Layout";
import ui from "@/components/ui/ui.module.css";
import { RECOMMENDATION_LABEL } from "@/lib/evaluate/engine";
import { DASH, date, dateTime } from "@/lib/format";
import { isRecommendation, originLabel } from "@/lib/review/console";
import type { ReleasedOrder } from "@/lib/review/orders";
import { effectivePromise } from "@/lib/review/rules";
import { COMPANY_STAGE_LABEL } from "@/lib/taxonomy";
import r from "./review.module.css";

/** Released Premium reports, newest first, with whether each met its promise. */
export function ReleasedTable({ orders }: { orders: readonly ReleasedOrder[] }) {
  return (
    <div className={ui.tableWrap}>
      <table className={ui.table}>
        <caption className="visually-hidden">Released Premium reports, newest first</caption>
        <thead>
          <tr>
            <th scope="col">Company</th>
            <th scope="col">Released</th>
            <th scope="col">Delivery</th>
            <th scope="col">Verdict</th>
            <th scope="col">Partner</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => {
            const promise = effectivePromise(order.clock, order.releasedAt);
            const late = promise !== null && order.releasedAt > promise;
            return (
              <tr key={order.id}>
                <td>
                  <span className={r.company}>
                    <Link href={`/review/orders/${order.id}`}>{order.companyName}</Link>
                    <span className={r.sub}>{COMPANY_STAGE_LABEL[order.stage]}</span>
                    {originLabel(order.customer) ? <span className={r.sub}>{originLabel(order.customer)}</span> : null}
                    {order.rereviewOfOrderId ? <Pill tone="accent">Re-review</Pill> : null}
                  </span>
                </td>
                <td className="num">{dateTime(order.releasedAt)}</td>
                <td>
                  {promise ? (
                    <span className={r.cellStack}>
                      <Pill tone={late ? "danger" : "ok"}>{late ? "Late" : "On time"}</Pill>
                      <span className={`${r.sub} num`}>Promised {date(promise)}</span>
                    </span>
                  ) : (
                    <span className={r.sub}>No promise set</span>
                  )}
                </td>
                <td>{isRecommendation(order.verdict) ? RECOMMENDATION_LABEL[order.verdict] : DASH}</td>
                <td>{order.partnerName ?? DASH}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
