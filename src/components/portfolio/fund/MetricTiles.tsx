import { DialogButton } from "@/components/portfolio/positions/DialogButton";
import { date, money, moneyExact, multiple, percent } from "@/lib/format";
import type { MetricSet, VehicleMetrics } from "@/lib/portfolio/metrics";
import { MetricInputs, type MetricKey, type PositionLabels } from "./MetricInputs";
import s from "./fund.module.css";

const irr = (value: number | null) => percent(value, { ratio: true, digits: 1 });

const IRR_UNDEFINED =
  "Not defined yet: an IRR needs money paid out and, on a later date, proceeds coming back or a mark on a holding. Holdings at cost don’t count.";

type Tile = { key: MetricKey; label: string; value: string; sub: string; formula: string[] };

function ratioFormula(
  name: string,
  set: MetricSet,
  kind: "gross" | "net",
  top: "total" | "distributed" | "nav",
  ccy: string,
  value: number | null,
): string {
  const paidIn = `${kind === "gross" ? "investments" : "net paid-in"} ${moneyExact(set.paidIn, ccy)}`;
  const numerator =
    top === "total"
      ? `(proceeds ${moneyExact(set.distributed, ccy)} + NAV ${moneyExact(set.nav, ccy)})`
      : top === "distributed"
        ? `proceeds ${moneyExact(set.distributed, ccy)}`
        : `NAV ${moneyExact(set.nav, ccy)}`;
  return `${kind === "gross" ? "Gross" : "Net"} ${name} = ${numerator} ÷ ${paidIn} = ${multiple(value)}`;
}

function tiles(m: VehicleMetrics, ccy: string): Tile[] {
  const { gross, net } = m;
  const netCosts = net.paidIn - gross.paidIn;
  return [
    {
      key: "paid_in",
      label: "Invested",
      value: money(gross.paidIn, ccy),
      sub: `${money(net.paidIn, ccy)} with fees and expenses`,
      formula: [
        `Gross paid-in = investments = ${moneyExact(gross.paidIn, ccy)}`,
        `Net paid-in = investments + management fees + fund expenses = ${moneyExact(gross.paidIn, ccy)} + ${moneyExact(netCosts, ccy)} = ${moneyExact(net.paidIn, ccy)}`,
      ],
    },
    {
      key: "nav",
      label: "Net asset value",
      value: money(m.nav, ccy),
      sub: `As of ${date(m.asOf)}`,
      formula: [
        `NAV = each position’s latest mark on or before ${date(m.asOf)}, or its cost without one = ${moneyExact(m.nav, ccy)}`,
      ],
    },
    {
      key: "tvpi",
      label: "TVPI",
      value: multiple(gross.tvpi),
      sub: `Net ${multiple(net.tvpi)}`,
      formula: [
        ratioFormula("TVPI", gross, "gross", "total", ccy, gross.tvpi),
        ratioFormula("TVPI", net, "net", "total", ccy, net.tvpi),
      ],
    },
    {
      key: "dpi",
      label: "DPI",
      value: multiple(gross.dpi),
      sub: `Net ${multiple(net.dpi)}`,
      formula: [
        ratioFormula("DPI", gross, "gross", "distributed", ccy, gross.dpi),
        ratioFormula("DPI", net, "net", "distributed", ccy, net.dpi),
      ],
    },
    {
      key: "rvpi",
      label: "RVPI",
      value: multiple(gross.rvpi),
      sub: `Net ${multiple(net.rvpi)}`,
      formula: [
        ratioFormula("RVPI", gross, "gross", "nav", ccy, gross.rvpi),
        ratioFormula("RVPI", net, "net", "nav", ccy, net.rvpi),
      ],
    },
    {
      key: "gross_irr",
      label: "Gross IRR",
      value: irr(gross.irr),
      sub: "Investments, proceeds, NAV",
      formula: [
        gross.irr == null
          ? IRR_UNDEFINED
          : `Gross IRR = the yearly rate (XIRR, actual/365) that sets the present value of the flows below to zero = ${irr(gross.irr)}`,
      ],
    },
    {
      key: "net_irr",
      label: "Net IRR",
      value: irr(net.irr),
      sub: "After fees and expenses",
      formula: [
        net.irr == null
          ? IRR_UNDEFINED
          : `Net IRR = XIRR over the gross flows plus management fees and fund expenses, before carried interest = ${irr(net.irr)}`,
      ],
    },
  ];
}

/** The vehicle's headline metrics; each opens the exact flows and marks it was computed from. */
export function MetricTiles({
  metrics,
  currency,
  positions,
  vehicleName,
}: {
  metrics: VehicleMetrics;
  currency: string;
  positions: PositionLabels;
  vehicleName: string;
}) {
  return (
    <ul className={s.tiles} aria-label={`${vehicleName} metrics`}>
      {tiles(metrics, currency).map((tile) => (
        <li key={tile.key} className={s.tile}>
          <span className={s.tileLabel}>{tile.label}</span>
          <b className={s.tileValue}>{tile.value}</b>
          <span className={s.tileSub}>{tile.sub}</span>
          <DialogButton
            label="Inputs"
            title={`${tile.label}: inputs`}
            variant="ghost"
            size="small"
            accessibleName={`Show the inputs for ${tile.label}`}
          >
            <MetricInputs metric={tile.key} metrics={metrics} currency={currency} positions={positions} formula={tile.formula} />
          </DialogButton>
        </li>
      ))}
    </ul>
  );
}
