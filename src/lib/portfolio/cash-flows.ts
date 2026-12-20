import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { cashFlows, lps, portfolioCompanies, positions, vehicles } from "@/db/schema";
import type { CashFlowKind, CashFlowStatus } from "./cash-flows-rules";
import type { Instrument } from "./positions-rules";

export type LedgerRow = {
  id: string;
  vehicleId: string;
  kind: CashFlowKind;
  status: CashFlowStatus;
  /** Positive, in the vehicle currency. */
  amount: number;
  flowDate: string;
  positionId: string | null;
  position: { companyName: string; instrument: Instrument } | null;
  lpName: string | null;
  note: string | null;
};

/** The workspace's cash flows, newest first; one vehicle's when `vehicleId` is given. */
export async function listCashFlows(workspaceId: string, vehicleId?: string): Promise<LedgerRow[]> {
  const rows = await getDb()
    .select({
      id: cashFlows.id,
      vehicleId: cashFlows.vehicleId,
      kind: cashFlows.kind,
      status: cashFlows.status,
      amount: cashFlows.amount,
      flowDate: cashFlows.flowDate,
      positionId: cashFlows.positionId,
      companyName: portfolioCompanies.name,
      instrument: positions.instrument,
      lpName: lps.name,
      note: cashFlows.note,
    })
    .from(cashFlows)
    .innerJoin(vehicles, and(eq(vehicles.id, cashFlows.vehicleId), eq(vehicles.workspaceId, workspaceId)))
    .leftJoin(positions, and(eq(positions.id, cashFlows.positionId), eq(positions.workspaceId, workspaceId)))
    .leftJoin(portfolioCompanies, eq(portfolioCompanies.id, positions.companyId))
    .leftJoin(lps, and(eq(lps.id, cashFlows.lpId), eq(lps.workspaceId, workspaceId)))
    .where(and(eq(cashFlows.workspaceId, workspaceId), vehicleId ? eq(cashFlows.vehicleId, vehicleId) : undefined))
    .orderBy(desc(cashFlows.flowDate), desc(cashFlows.createdAt));
  return rows.map(({ companyName, instrument, ...row }) => ({
    ...row,
    position: companyName && instrument ? { companyName, instrument } : null,
  }));
}
