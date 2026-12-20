import Link from "next/link";
import { Pill } from "@/components/ui/Layout";
import { money, relativeDays } from "@/lib/format";
import type { TriageRow } from "@/lib/intake/applications";
import { APPLICATION_STATUS_LABEL, applicationTags } from "@/lib/intake/triage-rules";
import { COMPANY_STAGE_LABEL } from "@/lib/taxonomy";
import { Score, ScoringPill } from "./Score";
import s from "./triage.module.css";

/** Applications ranked by fit score. The rank orders the work; it never decides it. */
export function ApplicationsList({ rows, base, now }: { rows: readonly TriageRow[]; base: string; now: Date }) {
  return (
    <ol className={s.list} aria-label="Applications, highest fit first">
      {rows.map((row) => {
        const tags = applicationTags(row);
        return (
          <li key={row.id} className={s.row}>
            <Score score={row.fitScore} status={row.scoringStatus} thesisSet={row.thesisSet} />
            <div className={s.company}>
              <Link href={`${base}/${row.id}`}>{row.companyName}</Link>
              <p className={s.oneLiner}>{row.oneLiner}</p>
              <p className={s.meta}>
                <span>{row.domain}</span>
                <span>{COMPANY_STAGE_LABEL[row.stage]}</span>
                <span className="num">{money(row.roundSize, row.currency)}</span>
                <span>{row.country}</span>
              </p>
            </div>
            <div className={s.tags}>
              {tags.length > 0 ? tags.map((tag) => <Pill key={tag.label} tone={tag.tone}>{tag.label}</Pill>) : null}
              {row.scoringStatus !== "scored" && row.scoringStatus !== "failed" ? <ScoringPill status={row.scoringStatus} /> : null}
            </div>
            <div className={s.when}>
              <Pill tone={row.status === "passed" ? "neutral" : row.status === "new" ? "accent" : "ok"}>
                {APPLICATION_STATUS_LABEL[row.status]}
              </Pill>
              <span>{relativeDays(row.submittedAt, now)}</span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
