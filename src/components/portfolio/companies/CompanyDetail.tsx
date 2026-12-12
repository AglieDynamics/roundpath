import { LineChart } from "@/components/portfolio/charts/LineChart";
import hs from "@/components/portfolio/positions/holdings.module.css";
import ui from "@/components/ui/ui.module.css";
import { dateTime, date, integer, money, moneyExact } from "@/lib/format";
import type { UpdateRow } from "@/lib/portfolio/companies";
import { effectiveRunway, kpiTrend, type KpiKey, type UpdateFigures } from "@/lib/portfolio/companies-rules";
import { fxRateLabel, needsFx, toVehicleCurrency } from "@/lib/portfolio/fx";
import type { PositionRow } from "@/lib/portfolio/positions";
import { INSTRUMENT_LABEL, MARK_METHOD_LABEL } from "@/lib/portfolio/positions-rules";
import { RUNWAY_ALERT_MONTHS, periodLabel, runwayLabel } from "@/lib/portfolio/updates-rules";
import s from "./companies.module.css";

type Chart = { key: KpiKey; title: string; money: boolean };

const CHARTS: Chart[] = [
  { key: "mrr", title: "MRR", money: true },
  { key: "burn", title: "Net burn", money: true },
  { key: "cash", title: "Cash", money: true },
  { key: "runwayMonths", title: "Runway", money: false },
  { key: "headcount", title: "Headcount", money: false },
];

/** One small chart per KPI over the given months, money in the latest update's currency. */
export function CompanyKpiCharts({
  updates,
  periods,
  currency,
}: {
  updates: UpdateFigures[];
  periods: string[];
  currency: string;
}) {
  const otherCurrency = updates.some((u) => periods.includes(u.period) && u.currency !== currency);
  return (
    <>
      {otherCurrency ? (
        <p className={hs.sub}>Months reported in a currency other than {currency} are left out of the money charts.</p>
      ) : null}
      <div className={s.charts}>
        {CHARTS.map((chart) => {
          const points = kpiTrend(updates, chart.key, periods, chart.money ? currency : undefined);
          return (
            <LineChart
              key={chart.key}
              title={chart.title}
              description={chart.key === "runwayMonths" ? "As reported, or cash ÷ net burn." : undefined}
              labels={points.map((p) => p.label)}
              series={[{ name: chart.title, values: points.map((p) => p.value), tone: "primary" }]}
              format={
                chart.money ? { kind: "money", currency } : chart.key === "runwayMonths" ? { kind: "months" } : { kind: "count" }
              }
              reference={
                chart.key === "runwayMonths" ? { value: RUNWAY_ALERT_MONTHS, label: `${RUNWAY_ALERT_MONTHS} months` } : undefined
              }
              emptyText={`No ${chart.title.toLowerCase()} reported in these months.`}
              height={140}
            />
          );
        })}
      </div>
    </>
  );
}

/** Every monthly update, newest first, with its figures, highlights and asks. */
export function UpdatesHistory({ updates }: { updates: UpdateRow[] }) {
  return (
    <ol className={s.updates}>
      {updates.map((u) => (
        <li key={u.id} className={s.update}>
          <div className={s.updateHead}>
            <h3>{periodLabel(u.period)}</h3>
            <span className={hs.sub}>
              Sent {dateTime(u.submittedAt)}
              {u.submittedByEmail ? ` by ${u.submittedByEmail}` : ""}
            </span>
          </div>
          <dl className={hs.facts}>
            <div>
              <dt>MRR</dt>
              <dd>{money(u.mrr, u.currency)}</dd>
            </div>
            <div>
              <dt>Net burn</dt>
              <dd>{money(u.burn, u.currency)}</dd>
            </div>
            <div>
              <dt>Cash</dt>
              <dd>{money(u.cash, u.currency)}</dd>
            </div>
            <div>
              <dt>Runway</dt>
              <dd>{runwayLabel(effectiveRunway(u))}</dd>
            </div>
            <div>
              <dt>Headcount</dt>
              <dd>{integer(u.headcount)}</dd>
            </div>
          </dl>
          {u.highlights || u.asks ? (
            <div className={s.notes}>
              {u.highlights ? (
                <div>
                  <h4>Highlights</h4>
                  <p>{u.highlights}</p>
                </div>
              ) : null}
              {u.asks ? (
                <div>
                  <h4>Asks</h4>
                  <p>{u.asks}</p>
                </div>
              ) : null}
            </div>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

/** Every mark on every position in the company, newest first. Marks are never overwritten. */
export function CompanyMarks({ positions }: { positions: PositionRow[] }) {
  const rows = positions
    .flatMap((p) => p.marks.map((mark) => ({ mark, position: p })))
    .sort((a, b) =>
      a.mark.markedOn === b.mark.markedOn
        ? b.mark.createdAt.getTime() - a.mark.createdAt.getTime()
        : a.mark.markedOn < b.mark.markedOn
          ? 1
          : -1,
    );
  if (rows.length === 0) return <p className={hs.muted}>No marks yet: positions are held at cost until you add one.</p>;
  return (
    <div className={ui.tableWrap}>
      <table className={ui.table}>
        <caption className="visually-hidden">Mark history</caption>
        <thead>
          <tr>
            <th scope="col">Marked on</th>
            <th scope="col">Position</th>
            <th scope="col">Method</th>
            <th scope="col" className={ui.num}>
              Value
            </th>
            <th scope="col">Note</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ mark, position: p }) => (
            <tr key={mark.id}>
              <td className="num">{date(mark.markedOn)}</td>
              <td>
                <div className={hs.cellMain}>
                  <span>{INSTRUMENT_LABEL[p.instrument]}</span>
                  <span className={hs.sub}>{p.vehicleName}</span>
                </div>
              </td>
              <td>{MARK_METHOD_LABEL[mark.method]}</td>
              <td>
                <div className={hs.numCell}>
                  <span className="num">{mark.method === "exited" ? "Realised" : moneyExact(mark.value, p.currency)}</span>
                  {needsFx(p.currency, p.vehicleCurrency) && mark.method !== "exited" ? (
                    <span className={`${hs.sub} num`}>
                      {moneyExact(toVehicleCurrency(mark.value, mark.fxRate), p.vehicleCurrency)} at {fxRateLabel(mark.fxRate)}
                    </span>
                  ) : null}
                </div>
              </td>
              <td>
                <div className={hs.cellMain}>
                  <span>{mark.note ?? ""}</span>
                  {mark.createdByName ? <span className={hs.sub}>{mark.createdByName}</span> : null}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
