import { Card } from "@/components/ui/Layout";
import { integer, money, percent } from "@/lib/format";
import type { RoundSummary } from "@/lib/raise/metrics";
import { RAISE_STAGE_LABEL, type RaiseStage } from "@/lib/taxonomy";
import s from "./dashboard.module.css";

const FILL_TONE: Partial<Record<RaiseStage, string>> = { committed: s.fillCommitted, passed: s.fillPassed };

/** Pipeline by stage, conversion between stages and median days to reply. */
export function RoundDashboard({ summary, currency }: { summary: RoundSummary; currency: string }) {
  const most = Math.max(1, ...summary.byStage.map((row) => row.count));
  return (
    <div className={s.grid}>
      <Card>
        <h3 className={s.panelTitle}>Pipeline by stage</h3>
        <ul className={s.stageList}>
          {summary.byStage.map((row) => (
            <li key={row.stage} className={s.stageRow}>
              <span>{RAISE_STAGE_LABEL[row.stage]}</span>
              <span className={s.track} aria-hidden="true">
                <span
                  className={[s.fill, FILL_TONE[row.stage] ?? ""].filter(Boolean).join(" ")}
                  style={{ width: `${(row.count / most) * 100}%` }}
                />
              </span>
              <span className={`${s.count} num`}>
                {integer(row.count)}
                <span className="visually-hidden"> investors</span>
              </span>
              <span className={`${s.amount} num`}>
                {row.targeted > 0 ? money(row.targeted, currency) : ""}
                {row.targeted > 0 ? <span className="visually-hidden"> targeted</span> : null}
              </span>
            </li>
          ))}
        </ul>
        <p className={s.caption}>Amounts are the sums targeted per investor in each column.</p>
      </Card>
      <div className={s.side}>
        <Card>
          <h3 className={s.panelTitle}>Conversion between stages</h3>
          <ul className={s.conversion}>
            {summary.conversion.map((row) => (
              <li key={row.from}>
                <span>
                  {RAISE_STAGE_LABEL[row.from]} to {RAISE_STAGE_LABEL[row.to]}
                </span>
                <span className="num">
                  <b>{percent(row.rate, { ratio: true, digits: 0 })}</b>
                  <small>
                    {integer(row.advanced)} of {integer(row.reached)}
                  </small>
                </span>
              </li>
            ))}
          </ul>
          <p className={s.caption}>Counts every investor that reached a stage, including those that later passed.</p>
        </Card>
        <Card>
          <h3 className={s.panelTitle}>Time to reply</h3>
          <p className={`${s.bigFigure} num`}>
            {integer(summary.medianDaysToReply)}
            <small>{summary.medianDaysToReply === null ? "no replies yet" : "median days"}</small>
          </p>
          <p className={s.caption}>
            From first contact to a meeting or a pass, across {integer(summary.replied)} investor
            {summary.replied === 1 ? "" : "s"} that replied.
          </p>
        </Card>
      </div>
    </div>
  );
}
