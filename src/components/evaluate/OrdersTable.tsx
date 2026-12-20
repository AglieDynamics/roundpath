import Link from "next/link";
import { Pill, type Tone } from "@/components/ui/Layout";
import ui from "@/components/ui/ui.module.css";
import type { OrderSummary } from "@/lib/evaluate/orders";
import { awaitingPayment } from "@/lib/evaluate/premium";
import { ORDER_STATE_LABEL, TIER_LABEL, type OrderState } from "@/lib/evaluate/tiers";
import { DASH, date } from "@/lib/format";

const STATE_TONE: Record<OrderState, Tone> = {
  ordered: "accent",
  ai_draft: "accent",
  in_review: "accent",
  questions: "warn",
  released: "ok",
  shared: "ok",
  withdrawn: "neutral",
  failed: "danger",
};

/** The workspace's evaluation orders, newest first. */
export function OrdersTable({ slug, orders }: { slug: string; orders: OrderSummary[] }) {
  return (
    <div className={ui.tableWrap}>
      <table className={ui.table}>
        <caption className="visually-hidden">Evaluation orders</caption>
        <thead>
          <tr>
            <th scope="col">Company</th>
            <th scope="col">Tier</th>
            <th scope="col">Status</th>
            <th scope="col">Ordered</th>
            <th scope="col">Released</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.id}>
              <td>
                <Link href={`/w/${slug}/raise/evaluations/${o.id}`}>{o.companyName}</Link>
              </td>
              <td>{TIER_LABEL[o.tier]}</td>
              <td>
                {awaitingPayment(o) ? <Pill tone="warn">Waiting for payment</Pill> : <Pill tone={STATE_TONE[o.state]}>{ORDER_STATE_LABEL[o.state]}</Pill>}
              </td>
              <td className="num">{date(o.createdAt)}</td>
              <td className="num">{o.releasedAt ? date(o.releasedAt) : DASH}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
