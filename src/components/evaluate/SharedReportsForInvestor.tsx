import Link from "next/link";
import { ButtonLink } from "@/components/ui/Button";
import { Pill } from "@/components/ui/Layout";
import { EmptyState } from "@/components/ui/States";
import type { InvestorSharedReport } from "@/lib/evaluate/shared-reports";
import { date, dateTime, integer } from "@/lib/format";
import s from "./evaluate.module.css";

const views = (n: number) => `${integer(n)} view${n === 1 ? "" : "s"}`;

/**
 * Evaluation reports shared with one investor on the raise board, with how they were read.
 * Load the rows with `loadSharedReportsForInvestor(workspaceId, raiseInvestorId)` from
 * `@/lib/evaluate/shared-reports`. Links are made and turned off on each evaluation's page.
 */
export function SharedReportsForInvestor({ slug, reports }: { slug: string; reports: InvestorSharedReport[] }) {
  if (reports.length === 0) {
    return (
      <EmptyState
        title="No evaluation shared yet"
        actions={
          <ButtonLink href={`/w/${slug}/raise/evaluations`} variant="secondary">
            Your evaluations
          </ButtonLink>
        }
      >
        Share a released Premium report with this investor from its page. They get a tracked link with a page that proves it was
        signed and not edited.
      </EmptyState>
    );
  }
  return (
    <ul className={s.list} aria-label="Evaluation reports shared with this investor">
      {reports.map((r) => (
        <li key={r.id}>
          <span className={s.shareHead}>
            <Link href={`/w/${slug}/raise/evaluations/${r.orderId}`}>{r.companyName}, Premium evaluation</Link>
            <Pill tone={r.revokedAt ? "neutral" : "ok"}>{r.revokedAt ? "Turned off" : "Live"}</Pill>
          </span>
          <span className={`${s.small} num`}>
            Shared {date(r.sharedAt)}
            {r.revokedAt ? `, turned off ${date(r.revokedAt)}` : ""} ·{" "}
            {r.views === 0 ? "Not opened yet" : `${views(r.views)}, last ${dateTime(r.lastViewedAt)}`}
          </span>
        </li>
      ))}
    </ul>
  );
}
