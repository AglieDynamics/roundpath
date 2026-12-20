import "server-only";
import { listCashFlows, type LedgerRow } from "./cash-flows";
import {
  computeVehicleMetrics,
  type MetricFlow,
  type MetricPosition,
  type VehicleMetrics,
  type VehicleMetricsInput,
} from "./metrics";
import { listPositions, type PositionRow } from "./positions";
import { listVehicles, type VehicleRow } from "./vehicles";

export type VehicleBook = {
  vehicle: VehicleRow;
  positions: PositionRow[];
  flows: LedgerRow[];
  /** Ready for computeVehicleMetrics / metricsOverTime. */
  input: VehicleMetricsInput;
};

function toMetricPosition(p: PositionRow): MetricPosition {
  return {
    id: p.id,
    companyName: p.companyName,
    instrument: p.instrument,
    status: p.status,
    currency: p.currency,
    investedOn: p.investedOn,
    convertedOn: p.convertedOn,
    cost: p.cost,
    fxRate: p.fxRate,
    marks: p.marks.map((m) => ({ id: m.id, markedOn: m.markedOn, value: m.value, method: m.method, fxRate: m.fxRate })),
  };
}

function toMetricFlow(f: LedgerRow): MetricFlow {
  return {
    id: f.id,
    kind: f.kind,
    status: f.status,
    amount: f.amount,
    flowDate: f.flowDate,
    positionId: f.positionId,
    note: f.note,
  };
}

/** Every vehicle in the workspace with its positions, ledger and metric inputs as of `asOf` (YYYY-MM-DD). */
export async function loadVehicleBooks(workspaceId: string, asOf: string): Promise<VehicleBook[]> {
  const [vehicles, positions, flows] = await Promise.all([
    listVehicles(workspaceId),
    listPositions(workspaceId),
    listCashFlows(workspaceId),
  ]);
  return vehicles.map((vehicle) => {
    const held = positions.filter((p) => p.vehicleId === vehicle.id);
    const ledger = flows.filter((f) => f.vehicleId === vehicle.id);
    return {
      vehicle,
      positions: held,
      flows: ledger,
      input: { asOf, positions: held.map(toMetricPosition), flows: ledger.map(toMetricFlow) },
    };
  });
}

/** TVPI, DPI, RVPI and gross and net IRR for every vehicle in the workspace, as of `asOf`. */
export async function loadVehicleMetrics(
  workspaceId: string,
  asOf: string,
): Promise<{ vehicle: VehicleRow; metrics: VehicleMetrics }[]> {
  const books = await loadVehicleBooks(workspaceId, asOf);
  return books.map((book) => ({ vehicle: book.vehicle, metrics: computeVehicleMetrics(book.input) }));
}
