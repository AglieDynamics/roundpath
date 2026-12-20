import type { OrderStep } from "@/lib/evaluate/premium";
import type { OrderState } from "@/lib/evaluate/tiers";
import { dateTime } from "@/lib/format";
import s from "./evaluate.module.css";

/** Ordered, AI draft, released: the steps of a Snapshot or Pro order. Premium uses `premiumSteps`. */
export function draftOrderSteps(order: { state: OrderState; createdAt: Date; releasedAt: Date | null }, draftedAt: Date | null): OrderStep[] {
  return [
    { key: "ordered", label: "Ordered", state: "done", detail: dateTime(order.createdAt) },
    order.state === "failed"
      ? { key: "draft", label: "AI draft", state: "failed", detail: "Failed" }
      : draftedAt
        ? { key: "draft", label: "AI draft", state: "done", detail: dateTime(draftedAt) }
        : { key: "draft", label: "AI draft", state: order.state === "ordered" ? "current" : "upcoming", detail: "Usually under 30 minutes" },
    order.releasedAt
      ? { key: "released", label: "Released", state: "done", detail: dateTime(order.releasedAt) }
      : { key: "released", label: "Released", state: "upcoming", detail: order.state === "withdrawn" ? "Withdrawn" : "Not yet" },
  ];
}

/** Where the order is and when each step happened. */
export function OrderTimeline({ steps }: { steps: OrderStep[] }) {
  return (
    <ol className={s.timeline} aria-label="Order progress" data-steps={steps.length}>
      {steps.map((step) => (
        <li key={step.key} className={s.step} data-state={step.state} aria-current={step.state === "current" ? "step" : undefined}>
          <b>{step.label}</b>
          <span className="num">{step.detail}</span>
        </li>
      ))}
    </ol>
  );
}
