import Link from "next/link";
import { Card } from "@/components/ui/Layout";
import { integer } from "@/lib/format";
import type { DealCard } from "@/lib/portfolio/deals";
import { periodLabel } from "@/lib/portfolio/updates-rules";
import type { LateCompany } from "@/lib/portfolio/home";
import { dueStatus } from "@/lib/raise/due";
import { DEAL_STAGE_LABEL, DEAL_STAGES, type DealStage } from "@/lib/taxonomy";
import s from "./home.module.css";

const STAGE_TONE: Partial<Record<DealStage, string>> = { closed: s.stageClosed, passed: s.stagePassed };

/** Deals per stage; each count opens the board filtered to that stage. */
export function StageStrip({ slug, counts }: { slug: string; counts: Record<DealStage, number> }) {
  return (
    <ul className={s.stages} aria-label="Deals by stage">
      {DEAL_STAGES.map((stage) => (
        <li key={stage}>
          <Link href={`/w/${slug}/portfolio/deals?stage=${stage}`} className={[s.stage, STAGE_TONE[stage] ?? ""].filter(Boolean).join(" ")}>
            <b className="num">{integer(counts[stage])}</b>
            <span>{DEAL_STAGE_LABEL[stage]}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Open deals whose next step is overdue or due within a week. */
export function AwaitingAction({ slug, deals, today }: { slug: string; deals: DealCard[]; today: string }) {
  return (
    <Card>
      <div className={s.cardHead}>
        <h2>Deals awaiting action</h2>
        <Link href={`/w/${slug}/portfolio/deals?view=table`}>All deals</Link>
      </div>
      {deals.length === 0 ? (
        <p className={s.muted}>Nothing overdue or due this week. Set a next step and due date on a deal to see it here.</p>
      ) : (
        <ul className={s.rows}>
          {deals.map((deal) => {
            const due = dueStatus(deal.dueDate, today);
            return (
              <li key={deal.id}>
                <span>
                  <Link href={`/w/${slug}/portfolio/deals/${deal.id}`} className={s.rowLink}>
                    {deal.companyName}
                  </Link>
                  <small>
                    {DEAL_STAGE_LABEL[deal.stage]} · {deal.nextStep ?? "Next step not set"}
                    {deal.ownerName ? ` · ${deal.ownerName}` : ""}
                  </small>
                </span>
                {due ? <span className={[s.due, due.tone === "overdue" ? s.overdue : ""].filter(Boolean).join(" ")}>{due.label}</span> : null}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/** Portfolio companies whose monthly update is late; `withUpdates` counts the companies sending them. */
export function LateUpdates({ slug, companies, withUpdates }: { slug: string; companies: LateCompany[]; withUpdates: number }) {
  return (
    <Card>
      <div className={s.cardHead}>
        <h2>Late founder updates</h2>
        <Link href={`/w/${slug}/portfolio/companies`}>Companies</Link>
      </div>
      {companies.length === 0 ? (
        <p className={s.muted}>
          {withUpdates === 0
            ? "No company sends you monthly updates yet. Add your portfolio companies in Companies and each gets an update link."
            : withUpdates === 1
              ? "The company sending you monthly updates is up to date."
              : `All ${integer(withUpdates)} companies sending you monthly updates are up to date.`}
        </p>
      ) : (
        <ul className={s.rows}>
          {companies.map((company) => (
            <li key={company.id}>
              <span>{company.name}</span>
              <span className={s.due}>{company.latestPeriod ? `Last: ${periodLabel(company.latestPeriod)}` : "No updates yet"}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
