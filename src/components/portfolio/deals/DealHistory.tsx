import { date } from "@/lib/format";
import type { DealHistoryEntry } from "@/lib/portfolio/deals";
import { DEAL_SOURCE_LABEL } from "@/lib/portfolio/deals-rules";
import { DEAL_STAGE_LABEL } from "@/lib/taxonomy";
import s from "./deals.module.css";

function describe(entry: DealHistoryEntry): string {
  if (entry.kind === "created") {
    return entry.source && entry.source !== "manual" ? `Added to Inbound from ${DEAL_SOURCE_LABEL[entry.source]}` : "Added to Inbound";
  }
  return `${DEAL_STAGE_LABEL[entry.from]} to ${DEAL_STAGE_LABEL[entry.to]}`;
}

/** Every stage change, newest first, ending with when the deal was added. */
export function DealHistory({ entries, addedAt }: { entries: DealHistoryEntry[]; addedAt: Date }) {
  const hasCreated = entries.some((e) => e.kind === "created");
  return (
    <ol className={s.list} aria-label="Stage history, newest first">
      {entries.map((entry) => (
        <li key={entry.id}>
          <span>
            {describe(entry)}
            {entry.actorName ? <small>by {entry.actorName}</small> : null}
          </span>
          <time dateTime={entry.at.toISOString()}>{date(entry.at)}</time>
        </li>
      ))}
      {hasCreated ? null : (
        <li>
          <span>Added</span>
          <time dateTime={addedAt.toISOString()}>{date(addedAt)}</time>
        </li>
      )}
    </ol>
  );
}
