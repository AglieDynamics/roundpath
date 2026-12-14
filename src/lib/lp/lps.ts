import "server-only";
import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { getDb } from "@/db";
import { cashFlows, lpCommitments, lps, user, vehicles } from "@/db/schema";
import { canUse } from "@/lib/entitlements";
import { loadVehicleBooks } from "@/lib/portfolio/fund";
import { computeVehicleMetrics } from "@/lib/portfolio/metrics";
import { hasRole, type WorkspaceContext } from "@/lib/session";
import {
  LP_FLOW_KINDS,
  allocateNav,
  capitalAccount,
  isLpFlowKind,
  lpMultiples,
  totalAccounts,
  type CapitalAccount,
  type LpFlow,
  type LpFlowKind,
  type LpMultiples,
} from "./capital-account";
import { portalState, type LpKind, type PortalState } from "./rules";

/** Members of a workspace with LP reporting change LPs, calls and reports; viewers and read-only workspaces can't. */
export function canEditLps(ctx: WorkspaceContext): boolean {
  return canUse(ctx.access, "lp_reporting") && hasRole(ctx, "member");
}

export type LpRecord = {
  id: string;
  name: string;
  email: string;
  kind: LpKind;
  portal: PortalState;
  invitedAt: Date | null;
  portalUserName: string | null;
  createdAt: Date;
};

const lpColumns = {
  id: lps.id,
  name: lps.name,
  email: lps.email,
  kind: lps.kind,
  userId: lps.userId,
  inviteTokenHash: lps.inviteTokenHash,
  invitedAt: lps.invitedAt,
  portalUserName: user.name,
  createdAt: lps.createdAt,
};

type LpSelect = { userId: string | null; inviteTokenHash: string | null; invitedAt: Date | null } & Omit<LpRecord, "portal">;

function toRecord({ userId, inviteTokenHash, ...row }: LpSelect, now: Date): LpRecord {
  return { ...row, portal: portalState({ userId, inviteTokenHash, invitedAt: row.invitedAt }, now) };
}

/** The workspace's LPs, by name, with where their portal access stands at `now`. */
export async function listLps(workspaceId: string, now: Date): Promise<LpRecord[]> {
  const rows = await getDb()
    .select(lpColumns)
    .from(lps)
    .leftJoin(user, eq(user.id, lps.userId))
    .where(eq(lps.workspaceId, workspaceId))
    .orderBy(asc(lps.name));
  return rows.map((row) => toRecord(row, now));
}

/** One of the workspace's LPs, or null when the id isn't theirs. */
export async function findLp(workspaceId: string, lpId: string, now: Date): Promise<LpRecord | null> {
  const [row] = await getDb()
    .select(lpColumns)
    .from(lps)
    .leftJoin(user, eq(user.id, lps.userId))
    .where(and(eq(lps.id, lpId), eq(lps.workspaceId, workspaceId)))
    .limit(1);
  return row ? toRecord(row, now) : null;
}

export type CommitmentRow = { id: string; lpId: string; lpName: string; vehicleId: string; amount: number; committedOn: string };

/** Commitments by the workspace's LPs to the workspace's vehicles; one LP's or one vehicle's when filtered. */
export async function listCommitments(
  workspaceId: string,
  filter: { lpId?: string; vehicleId?: string } = {},
): Promise<CommitmentRow[]> {
  return getDb()
    .select({
      id: lpCommitments.id,
      lpId: lpCommitments.lpId,
      lpName: lps.name,
      vehicleId: lpCommitments.vehicleId,
      amount: lpCommitments.amount,
      committedOn: lpCommitments.committedOn,
    })
    .from(lpCommitments)
    .innerJoin(lps, and(eq(lps.id, lpCommitments.lpId), eq(lps.workspaceId, workspaceId)))
    .innerJoin(vehicles, and(eq(vehicles.id, lpCommitments.vehicleId), eq(vehicles.workspaceId, workspaceId)))
    .where(
      and(
        filter.lpId ? eq(lpCommitments.lpId, filter.lpId) : undefined,
        filter.vehicleId ? eq(lpCommitments.vehicleId, filter.vehicleId) : undefined,
      ),
    )
    .orderBy(asc(lpCommitments.committedOn), asc(lps.name));
}

export type LpFlowRow = LpFlow & {
  id: string;
  lpId: string;
  lpName: string;
  lpEmail: string;
  vehicleId: string;
  noticeSentAt: Date | null;
  note: string | null;
  createdAt: Date;
};

/** LP capital calls and distributions, newest first; one LP's or one vehicle's when filtered. */
export async function listLpFlows(workspaceId: string, filter: { lpId?: string; vehicleId?: string } = {}): Promise<LpFlowRow[]> {
  const rows = await getDb()
    .select({
      id: cashFlows.id,
      lpId: cashFlows.lpId,
      lpName: lps.name,
      lpEmail: lps.email,
      vehicleId: cashFlows.vehicleId,
      kind: cashFlows.kind,
      status: cashFlows.status,
      amount: cashFlows.amount,
      flowDate: cashFlows.flowDate,
      calledOn: cashFlows.calledOn,
      dueDate: cashFlows.dueDate,
      noticeSentAt: cashFlows.noticeSentAt,
      note: cashFlows.note,
      createdAt: cashFlows.createdAt,
    })
    .from(cashFlows)
    .innerJoin(lps, and(eq(lps.id, cashFlows.lpId), eq(lps.workspaceId, workspaceId)))
    .where(
      and(
        eq(cashFlows.workspaceId, workspaceId),
        isNotNull(cashFlows.lpId),
        inArray(cashFlows.kind, LP_FLOW_KINDS),
        filter.lpId ? eq(cashFlows.lpId, filter.lpId) : undefined,
        filter.vehicleId ? eq(cashFlows.vehicleId, filter.vehicleId) : undefined,
      ),
    )
    .orderBy(desc(cashFlows.flowDate), desc(cashFlows.createdAt));
  return rows.flatMap(({ kind, lpId, ...row }) => (isLpFlowKind(kind) && lpId ? [{ ...row, kind, lpId }] : []));
}

export type LpAccountRow = {
  lpId: string;
  lpName: string;
  commitment: CommitmentRow;
  account: CapitalAccount;
  /** Share of the vehicle NAV; null before any LP has paid in. */
  navShare: number | null;
  navRatio: number | null;
  multiples: LpMultiples;
};

export type VehicleAccounts = {
  vehicle: { id: string; name: string; currency: string };
  asOf: string;
  nav: number;
  rows: LpAccountRow[];
  totals: CapitalAccount;
  /** Calls not yet received and distributions not yet paid. */
  pending: { calls: number; distributions: number };
};

/** The ledger as LpFlow inputs for the capital account math. */
function flowsFor(rows: readonly LpFlowRow[], lpId: string, vehicleId: string): LpFlow[] {
  return rows
    .filter((f) => f.lpId === lpId && f.vehicleId === vehicleId)
    .map((f) => ({ kind: f.kind, status: f.status, amount: f.amount, flowDate: f.flowDate, calledOn: f.calledOn, dueDate: f.dueDate }));
}

function pendingCount(rows: readonly LpFlowRow[], vehicleId: string, kind: LpFlowKind): number {
  return rows.filter((f) => f.vehicleId === vehicleId && f.kind === kind && f.status !== "settled").length;
}

/**
 * Every vehicle's LP capital accounts as of `asOf`, with each LP's NAV share (vehicle NAV
 * from the Fund page, allocated pro rata to paid-in capital) and the vehicle totals.
 */
export async function loadVehicleAccounts(workspaceId: string, asOf: string): Promise<VehicleAccounts[]> {
  const [books, commitments, flows] = await Promise.all([
    loadVehicleBooks(workspaceId, asOf),
    listCommitments(workspaceId),
    listLpFlows(workspaceId),
  ]);

  return books.map((book) => {
    const vehicle = { id: book.vehicle.id, name: book.vehicle.name, currency: book.vehicle.currency };
    const nav = computeVehicleMetrics(book.input).nav;
    const accounts = commitments
      .filter((c) => c.vehicleId === vehicle.id)
      .map((commitment) => ({
        commitment,
        account: capitalAccount(commitment.amount, flowsFor(flows, commitment.lpId, vehicle.id), asOf),
      }));
    const shares = allocateNav(
      nav,
      accounts.map((a) => ({ id: a.commitment.lpId, paidIn: a.account.paidIn })),
    );
    const rows = accounts
      .map(({ commitment, account }) => {
        const share = shares?.get(commitment.lpId) ?? null;
        return {
          lpId: commitment.lpId,
          lpName: commitment.lpName,
          commitment,
          account,
          navShare: share?.navShare ?? null,
          navRatio: share?.ratio ?? null,
          multiples: lpMultiples(account, share?.navShare ?? null),
        };
      })
      .sort((a, b) => a.lpName.localeCompare(b.lpName));
    return {
      vehicle,
      asOf,
      nav,
      rows,
      totals: totalAccounts(rows.map((r) => r.account)),
      pending: { calls: pendingCount(flows, vehicle.id, "capital_call"), distributions: pendingCount(flows, vehicle.id, "distribution") },
    };
  });
}

export type LpFlowDetail = LpFlowRow & { lpUserId: string | null; vehicleName: string; currency: string };

/** One of the workspace's LP calls or distributions with its LP and vehicle, or null when it isn't theirs. */
export async function findLpFlow(workspaceId: string, flowId: string): Promise<LpFlowDetail | null> {
  const [row] = await getDb()
    .select({
      id: cashFlows.id,
      lpId: cashFlows.lpId,
      lpName: lps.name,
      lpEmail: lps.email,
      lpUserId: lps.userId,
      vehicleId: cashFlows.vehicleId,
      vehicleName: vehicles.name,
      currency: vehicles.currency,
      kind: cashFlows.kind,
      status: cashFlows.status,
      amount: cashFlows.amount,
      flowDate: cashFlows.flowDate,
      calledOn: cashFlows.calledOn,
      dueDate: cashFlows.dueDate,
      noticeSentAt: cashFlows.noticeSentAt,
      note: cashFlows.note,
      createdAt: cashFlows.createdAt,
    })
    .from(cashFlows)
    .innerJoin(lps, and(eq(lps.id, cashFlows.lpId), eq(lps.workspaceId, workspaceId)))
    .innerJoin(vehicles, and(eq(vehicles.id, cashFlows.vehicleId), eq(vehicles.workspaceId, workspaceId)))
    .where(and(eq(cashFlows.id, flowId), eq(cashFlows.workspaceId, workspaceId), inArray(cashFlows.kind, LP_FLOW_KINDS)))
    .limit(1);
  if (!row) return null;
  const { kind, lpId, ...rest } = row;
  return isLpFlowKind(kind) && lpId ? { ...rest, kind, lpId } : null;
}
