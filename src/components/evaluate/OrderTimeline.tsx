import type { OrderState } from "@/lib/evaluate/tiers";
import { dateTime } from "@/lib/format";
import s from "./evaluate.module.css";

type StepState = "done" | "current" | "upcoming" | "failed";
type Step = { label: string; state: StepState; detail: string };

const IN_REVIEW: readonly OrderState[] = ["ai_draft", "in_review", "questions"];
const RELEASED: readonly OrderState[] = ["released", "shared"];

function steps(order: { tier: string; state: OrderState; createdAt: Date; releasedAt: Date | null }, draftedAt: Date | null): Step[] {
  const drafted = draftedAt !== null;
  const list: Step[] = [
    { label: "Ordered", state: "done", detail: dateTime(order.createdAt) },
    order.state === "failed"
      ? { label: "AI draft", state: "failed", detail: "Failed" }
      : drafted
        ? { label: "AI draft", state: "done", detail: dateTime(draftedAt) }
        : { label: "AI draft", state: order.state === "ordered" ? "current" : "upcoming", detail: "Usually under 30 minutes" },
  ];
  if (order.tier === "premium") {
    list.push({
      label: "Human review",
      state: RELEASED.includes(order.state) ? "done" : IN_REVIEW.includes(order.state) ? "current" : "upcoming",
      detail: order.state === "questions" ? "Waiting on your answers" : "Six signed gates",
    });
  }
  list.push(
    order.releasedAt
      ? { label: "Released", state: "done", detail: dateTime(order.releasedAt) }
      : { label: "Released", state: "upcoming", detail: order.state === "withdrawn" ? "Withdrawn" : "Not yet" },
  );
  return list;
}

/** Ordered, AI draft, (human review,) released: where the order is and when each step happened. */
export function OrderTimeline({
  order,
  draftedAt,
}: {
  order: { tier: string; state: OrderState; createdAt: Date; releasedAt: Date | null };
  draftedAt: Date | null;
}) {
  return (
    <ol className={s.timeline} aria-label="Order progress">
      {steps(order, draftedAt).map((step) => (
        <li key={step.label} className={s.step} data-state={step.state} aria-current={step.state === "current" ? "step" : undefined}>
          <b>{step.label}</b>
          <span className="num">{step.detail}</span>
        </li>
      ))}
    </ol>
  );
}
