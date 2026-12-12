import { date } from "@/lib/format";
import type { StageEvent } from "@/lib/raise/investor-detail";
import { RAISE_STAGE_LABEL } from "@/lib/taxonomy";
import s from "./investor.module.css";

/** Every stage change, newest first, ending with when the investor was added. */
export function StageHistory({ events, addedAt }: { events: StageEvent[]; addedAt: Date }) {
  return (
    <ol className={s.history} aria-label="Stage history, newest first">
      {events.map((e) => (
        <li key={e.id}>
          <span>
            {e.fromStage ? `${RAISE_STAGE_LABEL[e.fromStage]} to ` : ""}
            {RAISE_STAGE_LABEL[e.toStage]}
          </span>
          <time dateTime={e.at.toISOString()}>{date(e.at)}</time>
        </li>
      ))}
      <li>
        <span>Added to {RAISE_STAGE_LABEL.target}</span>
        <time dateTime={addedAt.toISOString()}>{date(addedAt)}</time>
      </li>
    </ol>
  );
}
