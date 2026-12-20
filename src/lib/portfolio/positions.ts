import "server-only";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { getDb, type Tx } from "@/db";
import { marks, portfolioCompanies, positions, user, vehicles } from "@/db/schema";
import { canUse } from "@/lib/entitlements";
import { hasRole, type WorkspaceContext } from "@/lib/session";
import type { Instrument, MarkMethod, PositionStatus } from "./positions-rules";

/** Members with full Portfolio access change holdings; viewers and read-only workspaces can't. */
export function canEditHoldings(ctx: WorkspaceContext): boolean {
  return canUse(ctx.access, "portfolio") && hasRole(ctx, "member");
}

export type MarkRow = {
  id: string;
  markedOn: string;
  value: number;
  method: MarkMethod;
  fxRate: number;
  fxDate: string | null;
  note: string | null;
  createdAt: Date;
  createdByName: string | null;
};

export type PositionRow = {
  id: string;
  vehicleId: string;
  vehicleName: string;
  vehicleCurrency: string;
  companyId: string;
  companyName: string;
  instrument: Instrument;
  status: PositionStatus;
  currency: string;
  investedOn: string;
  cost: number;
  fxRate: number;
  fxDate: string | null;
  ownershipPct: number | null;
  shares: number | null;
  valuationCap: number | null;
  discountPct: number | null;
  interestPct: number | null;
  maturityOn: string | null;
  convertedFromId: string | null;
  convertedOn: string | null;
  notes: string | null;
  /** In the order they were recorded. */
  marks: MarkRow[];
};

/** The workspace's positions (optionally one company's), newest investment first, each with its full mark history. */
export async function listPositions(workspaceId: string, filter: { companyId?: string } = {}): Promise<PositionRow[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: positions.id,
      vehicleId: positions.vehicleId,
      vehicleName: vehicles.name,
      vehicleCurrency: vehicles.currency,
      companyId: positions.companyId,
      companyName: portfolioCompanies.name,
      instrument: positions.instrument,
      status: positions.status,
      currency: positions.currency,
      investedOn: positions.investedOn,
      cost: positions.cost,
      fxRate: positions.fxRate,
      fxDate: positions.fxDate,
      ownershipPct: positions.ownershipPct,
      shares: positions.shares,
      valuationCap: positions.valuationCap,
      discountPct: positions.discountPct,
      interestPct: positions.interestPct,
      maturityOn: positions.maturityOn,
      convertedFromId: positions.convertedFromId,
      convertedOn: positions.convertedOn,
      notes: positions.notes,
    })
    .from(positions)
    .innerJoin(vehicles, and(eq(vehicles.id, positions.vehicleId), eq(vehicles.workspaceId, workspaceId)))
    .innerJoin(
      portfolioCompanies,
      and(eq(portfolioCompanies.id, positions.companyId), eq(portfolioCompanies.workspaceId, workspaceId)),
    )
    .where(and(eq(positions.workspaceId, workspaceId), filter.companyId ? eq(positions.companyId, filter.companyId) : undefined))
    .orderBy(desc(positions.investedOn), asc(portfolioCompanies.name));
  if (rows.length === 0) return [];

  const markRows = await db
    .select({
      id: marks.id,
      positionId: marks.positionId,
      markedOn: marks.markedOn,
      value: marks.value,
      method: marks.method,
      fxRate: marks.fxRate,
      fxDate: marks.fxDate,
      note: marks.note,
      createdAt: marks.createdAt,
      createdByName: user.name,
    })
    .from(marks)
    .leftJoin(user, eq(user.id, marks.createdBy))
    .where(
      inArray(
        marks.positionId,
        rows.map((r) => r.id),
      ),
    )
    .orderBy(asc(marks.createdAt), asc(marks.id));

  const byPosition = new Map<string, MarkRow[]>();
  for (const { positionId, ...mark } of markRows) {
    const list = byPosition.get(positionId) ?? [];
    list.push(mark);
    byPosition.set(positionId, list);
  }
  return rows.map((row) => ({ ...row, marks: byPosition.get(row.id) ?? [] }));
}

/** Positions that count toward the plan limit: everything except converted SAFEs and notes. */
export async function countCountedPositions(workspaceId: string, tx?: Tx): Promise<number> {
  const [row] = await (tx ?? getDb())
    .select({ n: sql<number>`count(*)::int` })
    .from(positions)
    .where(and(eq(positions.workspaceId, workspaceId), ne(positions.status, "converted")));
  return row?.n ?? 0;
}
