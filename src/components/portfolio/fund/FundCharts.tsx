import { BarCompare } from "@/components/portfolio/charts/BarCompare";
import { LineChart } from "@/components/portfolio/charts/LineChart";
import hs from "@/components/portfolio/positions/holdings.module.css";
import type { ExposureRow, MetricsPoint } from "@/lib/portfolio/metrics";

/** TVPI and IRR at each quarter end and today, gross against net. Two charts: never two scales on one. */
export function MetricsOverTime({ points }: { points: MetricsPoint[] }) {
  const labels = points.map((p) => p.label);
  return (
    <div className={hs.split}>
      <LineChart
        title="TVPI over time"
        description="At each quarter end, from the marks and flows known on that date."
        labels={labels}
        series={[
          { name: "Gross", values: points.map((p) => p.grossTvpi), tone: "primary" },
          { name: "Net", values: points.map((p) => p.netTvpi), tone: "secondary" },
        ]}
        format={{ kind: "multiple" }}
        reference={{ value: 1, label: "1.0× cost" }}
        emptyText="TVPI appears once the vehicle has an investment in the ledger."
      />
      <LineChart
        title="IRR over time"
        description="Annualised; early quarters swing widely."
        labels={labels}
        series={[
          { name: "Gross", values: points.map((p) => p.grossIrr), tone: "primary" },
          { name: "Net", values: points.map((p) => p.netIrr), tone: "secondary" },
        ]}
        format={{ kind: "ratio" }}
        emptyText="IRR appears once money has gone out and value has come back or been marked."
      />
    </div>
  );
}

/** Cost against current value of the active holdings by sector, stage, vintage and company. */
export function Exposure({
  currency,
  sector,
  stage,
  vintage,
  company,
}: {
  currency: string;
  sector: ExposureRow[];
  stage: ExposureRow[];
  vintage: ExposureRow[];
  company: ExposureRow[];
}) {
  const empty = "No active holdings yet.";
  return (
    <>
      <div className={hs.split}>
        <BarCompare title="By sector" rows={sector} currency={currency} emptyText={empty} />
        <BarCompare
          title="By stage"
          description="The company’s stage today."
          rows={stage}
          currency={currency}
          emptyText={empty}
        />
        <BarCompare
          title="By vintage"
          description="Year of the first investment."
          rows={vintage}
          currency={currency}
          emptyText={empty}
        />
      </div>
      <BarCompare title="Cost against value by company" rows={company} currency={currency} emptyText={empty} />
    </>
  );
}
