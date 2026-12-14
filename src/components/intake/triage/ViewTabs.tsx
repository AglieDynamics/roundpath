import Link from "next/link";
import { ScrollStrip } from "@/components/ui/ScrollStrip";
import { integer } from "@/lib/format";
import { TRIAGE_VIEW_LABEL, TRIAGE_VIEW_STATUSES, TRIAGE_VIEWS, type ApplicationStatus, type TriageView } from "@/lib/intake/triage-rules";
import s from "./triage.module.css";

/** Views of the list as links (shareable, back-button friendly), each with its count. */
export function ViewTabs({
  base,
  current,
  counts,
}: {
  base: string;
  current: TriageView;
  counts: Record<ApplicationStatus, number>;
}) {
  return (
    <ScrollStrip label="Application views" activeKey={current} listClassName={s.tabs}>
      {TRIAGE_VIEWS.map((view) => {
        const total = TRIAGE_VIEW_STATUSES[view].reduce((sum, status) => sum + counts[status], 0);
        return (
          <Link
            key={view}
            href={view === "review" ? base : `${base}?view=${view}`}
            aria-current={view === current ? "page" : undefined}
            scroll={false}
          >
            {TRIAGE_VIEW_LABEL[view]}
            <span className={`${s.count} num`}>{integer(total)}</span>
          </Link>
        );
      })}
    </ScrollStrip>
  );
}
