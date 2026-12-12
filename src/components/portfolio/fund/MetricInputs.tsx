import hs from "@/components/portfolio/positions/holdings.module.css";
import ui from "@/components/ui/ui.module.css";
import { date, moneyExact } from "@/lib/format";
import { CASH_FLOW_KIND_LABEL, CASH_FLOW_STATUS_LABEL } from "@/lib/portfolio/cash-flows-rules";
import { fxRateLabel } from "@/lib/portfolio/fx";
import type { ExclusionReason, ExcludedFlow, IrrFlow, MetricFlow, NavLine, VehicleMetrics } from "@/lib/portfolio/metrics";
import { INSTRUMENT_LABEL, MARK_METHOD_LABEL } from "@/lib/portfolio/positions-rules";
import s from "./fund.module.css";

/** Position id → "Acme · SAFE", for ledger rows that point at a position. */
export type PositionLabels = Record<string, string>;

const EXCLUSION_LABEL: Record<ExclusionReason, string> = {
  lp_level: "LP-level record, not a vehicle flow",
  not_settled: "Not settled yet",
  after_as_of: "Dated after today",
};

function FlowTable({
  title,
  flows,
  currency,
  positions,
}: {
  title: string;
  flows: MetricFlow[];
  currency: string;
  positions: PositionLabels;
}) {
  const total = flows.reduce((sum, f) => sum + f.amount, 0);
  return (
    <section>
      <h3>{title}</h3>
      {flows.length === 0 ? (
        <p className={hs.muted}>None recorded.</p>
      ) : (
        <div className={ui.tableWrap}>
          <table className={ui.table}>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Position or note</th>
                <th scope="col" className={ui.num}>
                  Amount
                </th>
              </tr>
            </thead>
            <tbody>
              {flows.map((f) => (
                <tr key={f.id}>
                  <td className="num">{date(f.flowDate)}</td>
                  <td>
                    {[f.positionId ? positions[f.positionId] : null, f.note].filter(Boolean).join(" · ") ||
                      CASH_FLOW_KIND_LABEL[f.kind]}
                  </td>
                  <td className={ui.num}>{moneyExact(f.amount, currency)}</td>
                </tr>
              ))}
              <tr>
                <td colSpan={2}>
                  <b>Total</b>
                </td>
                <td className={ui.num}>
                  <b>{moneyExact(total, currency)}</b>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function basisLabel(line: NavLine): string {
  if (line.basis === "converted") return "Converted: value moved to the equity position";
  if (line.basis === "cost" || !line.mark) return "At cost, no mark yet";
  return `${MARK_METHOD_LABEL[line.mark.method]} mark, ${date(line.mark.markedOn)}`;
}

function NavTable({ metrics, currency }: { metrics: VehicleMetrics; currency: string }) {
  return (
    <section>
      <h3>Net asset value</h3>
      {metrics.navLines.length === 0 ? (
        <p className={hs.muted}>No positions held yet.</p>
      ) : (
        <div className={ui.tableWrap}>
          <table className={ui.table}>
            <thead>
              <tr>
                <th scope="col">Position</th>
                <th scope="col">Basis</th>
                <th scope="col" className={ui.num}>
                  Value
                </th>
                <th scope="col" className={ui.num}>
                  In {currency}
                </th>
              </tr>
            </thead>
            <tbody>
              {metrics.navLines.map((line) => (
                <tr key={line.positionId}>
                  <td>
                    {line.companyName} · {INSTRUMENT_LABEL[line.instrument]}
                  </td>
                  <td>{basisLabel(line)}</td>
                  <td className={ui.num}>
                    {moneyExact(line.localValue, line.currency)}
                    {line.currency !== currency ? <span className={hs.sub}> at {fxRateLabel(line.fxRate)}</span> : null}
                  </td>
                  <td className={ui.num}>{moneyExact(line.value, currency)}</td>
                </tr>
              ))}
              <tr>
                <td colSpan={3}>
                  <b>Total</b>
                </td>
                <td className={ui.num}>
                  <b>{moneyExact(metrics.nav, currency)}</b>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function IrrTable({ flows, currency, shortHistory }: { flows: IrrFlow[]; currency: string; shortHistory: boolean }) {
  return (
    <section>
      <h3>Dated flows solved for the IRR</h3>
      {shortHistory ? <p className={hs.sub}>Less than a year of history: the annualised rate swings widely.</p> : null}
      {flows.length === 0 ? (
        <p className={hs.muted}>No flows yet.</p>
      ) : (
        <div className={ui.tableWrap}>
          <table className={ui.table}>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Flow</th>
                <th scope="col" className={ui.num}>
                  Amount
                </th>
              </tr>
            </thead>
            <tbody>
              {flows.map((f, i) => (
                <tr key={f.flowId ?? `nav-${i}`}>
                  <td className="num">{date(f.date)}</td>
                  <td>{f.label}</td>
                  <td className={`${ui.num} ${f.amount > 0 ? s.in : s.out}`}>
                    {f.amount > 0 ? "+" : ""}
                    {moneyExact(f.amount, currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Excluded({ excluded, currency }: { excluded: ExcludedFlow[]; currency: string }) {
  if (excluded.length === 0) return null;
  return (
    <section>
      <h3>Not counted</h3>
      <ul className={hs.history}>
        {excluded.map(({ flow, reason }) => (
          <li key={flow.id}>
            <span>
              {CASH_FLOW_KIND_LABEL[flow.kind]} · {moneyExact(flow.amount, currency)}
              {flow.status !== "settled" ? ` · ${CASH_FLOW_STATUS_LABEL[flow.status]}` : ""}
            </span>
            <span className={`${hs.sub} num`}>{date(flow.flowDate)}</span>
            <span className={hs.sub}>{EXCLUSION_LABEL[reason]}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export type MetricKey = "paid_in" | "nav" | "tvpi" | "dpi" | "rvpi" | "gross_irr" | "net_irr";

/**
 * Everything one metric was computed from: its formula with the actual numbers, then the
 * exact flows and marks behind each term, and the ledger entries left out and why.
 */
export function MetricInputs({
  metric,
  metrics,
  currency,
  positions,
  formula,
}: {
  metric: MetricKey;
  metrics: VehicleMetrics;
  currency: string;
  positions: PositionLabels;
  formula: string[];
}) {
  const { flows } = metrics;
  const needsPaidIn = metric !== "nav" && metric !== "gross_irr" && metric !== "net_irr";
  const needsNav = metric === "nav" || metric === "tvpi" || metric === "rvpi";
  const needsProceeds = metric === "tvpi" || metric === "dpi";

  return (
    <div className={s.inputs}>
      <div className={s.formula}>
        {formula.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      {metric === "gross_irr" ? (
        <IrrTable flows={metrics.gross.irrFlows} currency={currency} shortHistory={metrics.shortHistory} />
      ) : null}
      {metric === "net_irr" ? (
        <IrrTable flows={metrics.net.irrFlows} currency={currency} shortHistory={metrics.shortHistory} />
      ) : null}
      {needsPaidIn ? <FlowTable title="Investments" flows={flows.investments} currency={currency} positions={positions} /> : null}
      {needsPaidIn ? (
        <FlowTable title="Management fees (net only)" flows={flows.fees} currency={currency} positions={positions} />
      ) : null}
      {needsPaidIn ? (
        <FlowTable title="Fund expenses (net only)" flows={flows.expenses} currency={currency} positions={positions} />
      ) : null}
      {needsProceeds ? <FlowTable title="Proceeds" flows={flows.proceeds} currency={currency} positions={positions} /> : null}
      {needsNav ? <NavTable metrics={metrics} currency={currency} /> : null}
      <Excluded excluded={metrics.excluded} currency={currency} />
    </div>
  );
}
