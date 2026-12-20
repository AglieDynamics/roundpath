import { dateTime } from "@/lib/format";
import type { OverrideEntry } from "@/lib/review/orders";
import r from "./review.module.css";

/** Every change to an AI score on the order, oldest first. Each shows on the released report. */
export function OverridesList({ overrides }: { overrides: readonly OverrideEntry[] }) {
  if (overrides.length === 0) return <p className={r.muted}>No scores changed. The draft stands as the AI scored it.</p>;
  return (
    <ol className={r.overrides}>
      {overrides.map((o) => (
        <li key={o.id}>
          <span>
            <b>
              {o.dimension} · {o.subScore} {o.criterionName}
            </b>{" "}
            <span className={r.change}>
              {o.fromScore}/5 → {o.toScore}/5
            </span>
          </span>
          <span>{o.reason}</span>
          <span className={`${r.sub} num`}>
            {o.byName} at {o.gate}, {dateTime(o.createdAt)}
          </span>
        </li>
      ))}
    </ol>
  );
}
