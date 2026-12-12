import Link from "next/link";
import { Sparkline } from "@/components/portfolio/charts/Sparkline";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { Pill } from "@/components/ui/Layout";
import ui from "@/components/ui/ui.module.css";
import { integer, money, percent } from "@/lib/format";
import type { CompanyRow } from "@/lib/portfolio/companies";
import { trendChange, type CompanySnapshot } from "@/lib/portfolio/companies-rules";
import { RUNWAY_ALERT_MONTHS, UPDATE_STATUS_LABEL, periodLabel, runwayLabel } from "@/lib/portfolio/updates-rules";
import { ManageCompanyButton } from "./CompanyDialogs";
import { CopyUpdateLink } from "./CopyUpdateLink";
import { UPDATE_STATUS_TONE, companyMeta } from "./company-display";
import s from "./companies.module.css";

export type CompanyListRow = { company: CompanyRow; snapshot: CompanySnapshot; updateUrl: string };

/** Latest month's KPIs per company, the runway flag and where its monthly update stands. */
export function CompaniesTable({ slug, rows, canEdit }: { slug: string; rows: CompanyListRow[]; canEdit: boolean }) {
  return (
    <div className={ui.tableWrap}>
      <table className={ui.table}>
        <caption className="visually-hidden">Portfolio companies</caption>
        <thead>
          <tr>
            <th scope="col">Company</th>
            <th scope="col" className={ui.num}>
              MRR
            </th>
            <th scope="col" className={ui.num}>
              Net burn
            </th>
            <th scope="col" className={ui.num}>
              Runway
            </th>
            <th scope="col" className={ui.num}>
              Headcount
            </th>
            <th scope="col">Monthly update</th>
            <th scope="col">
              <span className="visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ company, snapshot, updateUrl }) => {
            const { latest } = snapshot;
            const change = trendChange(snapshot.mrrTrend);
            const meta = companyMeta(company);
            return (
              <tr key={company.id}>
                <td>
                  <div className={hs.cellMain}>
                    <Link href={`/w/${slug}/portfolio/companies/${company.id}`}>{company.name}</Link>
                    {meta ? <span className={hs.sub}>{meta}</span> : null}
                  </div>
                </td>
                <td>
                  <div className={s.trendCell}>
                    <Sparkline
                      values={snapshot.mrrTrend.map((p) => p.value)}
                      label={`MRR over the last ${snapshot.mrrTrend.length} months`}
                    />
                    <div className={s.figure}>
                      <span className="num">{money(latest?.mrr, latest?.currency)}</span>
                      {change ? (
                        <span className={`${hs.sub} num`}>
                          <span className={change.ratio >= 0 ? s.up : s.down}>
                            {change.ratio >= 0 ? "+" : ""}
                            {percent(change.ratio, { ratio: true, digits: 0 })}
                          </span>{" "}
                          since {change.since}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </td>
                <td className={ui.num}>{money(latest?.burn, latest?.currency)}</td>
                <td>
                  <div className={s.figure}>
                    <span className="num">{runwayLabel(snapshot.runway)}</span>
                    {snapshot.runwayAlert ? <Pill tone="danger">Under {RUNWAY_ALERT_MONTHS} months</Pill> : null}
                  </div>
                </td>
                <td className={ui.num}>{integer(latest?.headcount)}</td>
                <td>
                  <div className={hs.stackCell}>
                    <Pill tone={UPDATE_STATUS_TONE[snapshot.status]}>{UPDATE_STATUS_LABEL[snapshot.status]}</Pill>
                    <span className={hs.sub}>{latest ? `Latest: ${periodLabel(latest.period)}` : "No update yet"}</span>
                  </div>
                </td>
                <td className={hs.actionsCell}>
                  <span className={hs.rowActions}>
                    {company.updatesEnabled ? (
                      <CopyUpdateLink url={updateUrl} companyName={company.name} fallback="Open Manage to select the link." />
                    ) : null}
                    <ManageCompanyButton
                      slug={slug}
                      disabled={!canEdit}
                      company={{
                        id: company.id,
                        name: company.name,
                        website: company.website,
                        sector: company.sector,
                        stage: company.stage,
                        country: company.country,
                        founderEmail: company.founderEmail,
                        updatesEnabled: company.updatesEnabled,
                        updateUrl,
                        hasPositions: company.positions > 0,
                      }}
                    />
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
