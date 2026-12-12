import { LineChart } from "@/components/portfolio/charts/LineChart";
import type { PortfolioPoint } from "@/lib/portfolio/companies-rules";
import { RUNWAY_ALERT_MONTHS } from "@/lib/portfolio/updates-rules";
import s from "./companies.module.css";

const reporting = (points: PortfolioPoint[]) =>
  points.map((p) => (p.reporting > 0 ? `${p.reporting} ${p.reporting === 1 ? "company" : "companies"} reporting` : "No reports"));

/** Reported MRR (one chart per reporting currency) and median runway, month by month. */
export function PortfolioTrends({
  mrr,
  runway,
}: {
  mrr: { currency: string; points: PortfolioPoint[] }[];
  runway: PortfolioPoint[];
}) {
  return (
    <div className={s.charts}>
      {mrr.map(({ currency, points }) => (
        <LineChart
          key={currency}
          title={mrr.length > 1 ? `Reported MRR in ${currency}` : "Reported MRR"}
          description="Sum across the companies that reported each month."
          labels={points.map((p) => p.label)}
          series={[{ name: "MRR", values: points.map((p) => p.value), tone: "primary" }]}
          notes={reporting(points)}
          format={{ kind: "money", currency }}
          emptyText="No MRR reported in the last 12 months."
        />
      ))}
      <LineChart
        title="Median runway"
        description="Across the companies that reported each month."
        labels={runway.map((p) => p.label)}
        series={[{ name: "Median runway", values: runway.map((p) => p.value), tone: "primary" }]}
        notes={reporting(runway)}
        format={{ kind: "months" }}
        reference={{ value: RUNWAY_ALERT_MONTHS, label: `${RUNWAY_ALERT_MONTHS} months` }}
        emptyText="No runway reported in the last 12 months."
      />
    </div>
  );
}
