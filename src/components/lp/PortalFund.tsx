import hs from "@/components/portfolio/positions/holdings.module.css";
import { Pill } from "@/components/ui/Layout";
import { Alert, EmptyState } from "@/components/ui/States";
import ui from "@/components/ui/ui.module.css";
import { DASH, date, moneyExact } from "@/lib/format";
import { lpMultiples } from "@/lib/lp/capital-account";
import { parsePeriod } from "@/lib/lp/periods";
import type { PortalFund as PortalFundData, PortalNotice } from "@/lib/lp/portal";
import { LP_FLOW_LABEL, MONEY_NOTE_FOR_LPS, lpFlowStatusLabel } from "@/lib/lp/rules";
import { REPORT_KIND_LABEL } from "@/lib/lp/template";
import { CapitalAccountCard } from "./CapitalAccountCard";
import { ComplianceNote } from "./ComplianceNote";
import { DownloadLink } from "./DownloadLink";
import s from "./lp.module.css";

function Notices({ rows, caption }: { rows: PortalNotice[]; caption: string }) {
  return (
    <div className={ui.tableWrap}>
      <table className={ui.table}>
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Notice</th>
            <th scope="col" className={ui.num}>
              Amount
            </th>
            <th scope="col">Due or payment date</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((n) => (
            <tr key={n.id}>
              <td className="num">{date(n.flowDate)}</td>
              <td>
                <div className={hs.cellMain}>
                  <span>
                    {LP_FLOW_LABEL[n.kind]} <Pill tone={n.status === "settled" ? "ok" : "warn"}>{lpFlowStatusLabel(n.kind, n.status)}</Pill>
                  </span>
                  <span className={hs.sub}>
                    {n.vehicleName}
                    {n.note ? ` · ${n.note}` : ""}
                  </span>
                </div>
              </td>
              <td className={ui.num}>{moneyExact(n.amount, n.currency)}</td>
              <td className="num">{n.status === "settled" ? DASH : date(n.dueDate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One fund's view for its LP: their capital accounts, documents and notices, nothing else. */
export function PortalFund({ fund, today }: { fund: PortalFundData; today: string }) {
  const headingId = `fund-${fund.lpId}`;
  if (!fund.available) {
    return (
      <section className={s.fund} aria-labelledby={headingId}>
        <h2 id={headingId}>{fund.managerName}</h2>
        <Alert tone="warn">{fund.managerName}’s LP portal isn’t available right now. Ask them for copies of your documents.</Alert>
      </section>
    );
  }
  return (
    <section className={s.fund} aria-labelledby={headingId}>
      <div className={hs.sectionHead}>
        <div>
          <h2 id={headingId}>{fund.managerName}</h2>
          <p>As {fund.lpName}</p>
        </div>
      </div>

      <section className={hs.section} aria-label={`Your capital accounts with ${fund.managerName}`}>
        {fund.vehicles.length === 0 ? (
          <EmptyState title="No commitments recorded yet">{fund.managerName} hasn’t recorded a commitment for you yet.</EmptyState>
        ) : (
          fund.vehicles.map((v) => {
            const statement = v.latestStatement;
            const periodLabel = statement ? (parsePeriod(statement.period)?.label ?? statement.period) : null;
            const multiples = lpMultiples(v.account, statement?.navShare ?? null);
            return (
              <CapitalAccountCard
                key={v.id}
                title={v.name}
                subtitle={`Committed ${date(v.committedOn)} · ${v.currency} · ledger as of ${date(today)}`}
                currency={v.currency}
                account={v.account}
                nav={
                  statement
                    ? {
                        navShare: statement.navShare,
                        ratio: null,
                        tvpi: statement.tvpi,
                        dpi: multiples.dpi,
                        source: `from your ${periodLabel} statement${statement.asOf ? ` (as of ${date(statement.asOf)})` : ""}`,
                      }
                    : null
                }
              />
            );
          })
        )}
      </section>

      <section className={hs.section} aria-labelledby={`${headingId}-docs`}>
        <h3 id={`${headingId}-docs`} className={s.subhead}>
          Statements and letters
        </h3>
        {fund.documents.length === 0 ? (
          <EmptyState title="No documents yet">Your statements and the fund’s letters appear here once {fund.managerName} publishes them.</EmptyState>
        ) : (
          <ul className={s.docs}>
            {fund.documents.map((d) => (
              <li key={d.id}>
                <span>
                  <b>{d.title}</b>
                  <span className={hs.sub}>
                    {REPORT_KIND_LABEL[d.kind]} · published {date(d.publishedAt)}
                  </span>
                </span>
                <DownloadLink href={`/lp/reports/${d.id}/pdf`} label="Download PDF" accessibleName={`Download ${d.title} as PDF`} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={hs.section} aria-labelledby={`${headingId}-notices`}>
        <h3 id={`${headingId}-notices`} className={s.subhead}>
          Capital calls and distributions
        </h3>
        <ComplianceNote>{MONEY_NOTE_FOR_LPS}</ComplianceNote>
        {fund.notices.length === 0 ? (
          <EmptyState title="Nothing addressed to you yet">Capital calls and distributions for you appear here.</EmptyState>
        ) : (
          <Notices rows={fund.notices} caption={`Capital calls and distributions from ${fund.managerName}`} />
        )}
      </section>
    </section>
  );
}
