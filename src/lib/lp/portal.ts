import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { cashFlows, lpCommitments, lpReports, lps, subscriptions, vehicles, workspaces } from "@/db/schema";
import { canView, computeAccess } from "@/lib/entitlements";
import type { CashFlowStatus } from "@/lib/portfolio/cash-flows-rules";
import { LP_FLOW_KINDS, capitalAccount, isLpFlowKind, type CapitalAccount, type LpFlowKind } from "./capital-account";
import type { ReportFigures, ReportKind } from "./template";

/**
 * The LP portal's data. Everything here starts from the signed-in user's own LP rows
 * (lps.userId) and only reaches rows linked to those LP ids: their commitments, their calls
 * and distributions, their statements, and the letters of vehicles they committed to.
 */

export type PortalVehicle = {
  id: string;
  name: string;
  currency: string;
  commitment: number;
  committedOn: string;
  /** From the ledger as of today. */
  account: CapitalAccount;
  /** NAV share and TVPI from the latest published statement; NAV is only shared once published. */
  latestStatement: { period: string; asOf: string | null; navShare: number | null; tvpi: number | null } | null;
};

export type PortalDocument = {
  id: string;
  kind: ReportKind;
  title: string;
  period: string;
  vehicleName: string;
  publishedAt: Date;
};

export type PortalNotice = {
  id: string;
  kind: LpFlowKind;
  status: CashFlowStatus;
  amount: number;
  currency: string;
  vehicleName: string;
  flowDate: string;
  dueDate: string | null;
  noticeSentAt: Date | null;
  note: string | null;
};

export type PortalFund = {
  lpId: string;
  lpName: string;
  managerName: string;
  /** The manager's plan still includes LP reporting (full or read-only). */
  available: boolean;
  vehicles: PortalVehicle[];
  documents: PortalDocument[];
  notices: PortalNotice[];
};

function numberFigure(figures: ReportFigures, name: string): number | null {
  const value = figures[name];
  return typeof value === "number" ? value : null;
}

/** Every fund that has linked this user as an LP, with only that LP's own records. */
export async function loadPortal(userId: string, today: string): Promise<PortalFund[]> {
  const db = getDb();
  const mine = await db
    .select({ lpId: lps.id, lpName: lps.name, workspaceId: lps.workspaceId, managerName: workspaces.name, subscription: subscriptions })
    .from(lps)
    .innerJoin(workspaces, eq(workspaces.id, lps.workspaceId))
    .leftJoin(subscriptions, eq(subscriptions.workspaceId, lps.workspaceId))
    .where(eq(lps.userId, userId))
    .orderBy(asc(workspaces.name), asc(lps.name));
  if (mine.length === 0) return [];
  const lpIds = mine.map((m) => m.lpId);

  const [commitments, flows, statements, letters] = await Promise.all([
    db
      .select({
        lpId: lpCommitments.lpId,
        vehicleId: vehicles.id,
        name: vehicles.name,
        currency: vehicles.currency,
        amount: lpCommitments.amount,
        committedOn: lpCommitments.committedOn,
      })
      .from(lpCommitments)
      .innerJoin(lps, eq(lps.id, lpCommitments.lpId))
      .innerJoin(vehicles, and(eq(vehicles.id, lpCommitments.vehicleId), eq(vehicles.workspaceId, lps.workspaceId)))
      .where(and(inArray(lpCommitments.lpId, lpIds), eq(lps.userId, userId)))
      .orderBy(asc(vehicles.name)),
    db
      .select({
        id: cashFlows.id,
        lpId: cashFlows.lpId,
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
      })
      .from(cashFlows)
      .innerJoin(lps, and(eq(lps.id, cashFlows.lpId), eq(lps.workspaceId, cashFlows.workspaceId)))
      .innerJoin(vehicles, and(eq(vehicles.id, cashFlows.vehicleId), eq(vehicles.workspaceId, cashFlows.workspaceId)))
      .where(and(inArray(cashFlows.lpId, lpIds), eq(lps.userId, userId), inArray(cashFlows.kind, LP_FLOW_KINDS)))
      .orderBy(desc(cashFlows.flowDate), desc(cashFlows.createdAt)),
    db
      .select({
        id: lpReports.id,
        lpId: lps.id,
        vehicleId: lpReports.vehicleId,
        vehicleName: vehicles.name,
        kind: lpReports.kind,
        title: lpReports.title,
        period: lpReports.period,
        figures: lpReports.figures,
        publishedAt: lpReports.publishedAt,
      })
      .from(lpReports)
      .innerJoin(lps, and(eq(lps.id, lpReports.lpId), eq(lps.workspaceId, lpReports.workspaceId)))
      .innerJoin(vehicles, eq(vehicles.id, lpReports.vehicleId))
      .where(and(inArray(lps.id, lpIds), eq(lps.userId, userId), isNotNull(lpReports.publishedAt), eq(lpReports.kind, "capital_account")))
      .orderBy(desc(lpReports.period), desc(lpReports.publishedAt)),
    db
      .select({
        id: lpReports.id,
        lpId: lps.id,
        vehicleName: vehicles.name,
        kind: lpReports.kind,
        title: lpReports.title,
        period: lpReports.period,
        publishedAt: lpReports.publishedAt,
      })
      .from(lpReports)
      .innerJoin(lpCommitments, eq(lpCommitments.vehicleId, lpReports.vehicleId))
      .innerJoin(lps, and(eq(lps.id, lpCommitments.lpId), eq(lps.workspaceId, lpReports.workspaceId)))
      .innerJoin(vehicles, eq(vehicles.id, lpReports.vehicleId))
      .where(
        and(
          inArray(lps.id, lpIds),
          eq(lps.userId, userId),
          isNull(lpReports.lpId),
          isNotNull(lpReports.publishedAt),
          eq(lpReports.kind, "quarterly_letter"),
        ),
      )
      .orderBy(desc(lpReports.period), desc(lpReports.publishedAt)),
  ]);

  return mine.map((m) => {
    const available = canView(computeAccess(m.subscription), "lp_reporting");
    if (!available) return { lpId: m.lpId, lpName: m.lpName, managerName: m.managerName, available, vehicles: [], documents: [], notices: [] };

    const ownFlows = flows.flatMap(({ kind, lpId, ...f }) => (lpId === m.lpId && isLpFlowKind(kind) ? [{ ...f, kind }] : []));
    const ownStatements = statements.filter((s) => s.lpId === m.lpId);
    const vehicleRows = commitments
      .filter((c) => c.lpId === m.lpId)
      .map((c): PortalVehicle => {
        const latest = ownStatements.find((s) => s.vehicleId === c.vehicleId) ?? null;
        return {
          id: c.vehicleId,
          name: c.name,
          currency: c.currency,
          commitment: c.amount,
          committedOn: c.committedOn,
          account: capitalAccount(
            c.amount,
            ownFlows.filter((f) => f.vehicleId === c.vehicleId),
            today,
          ),
          latestStatement: latest
            ? {
                period: latest.period,
                asOf: typeof latest.figures.as_of === "string" ? latest.figures.as_of : null,
                navShare: numberFigure(latest.figures, "lp_nav_share"),
                tvpi: numberFigure(latest.figures, "lp_tvpi"),
              }
            : null,
        };
      });
    const documents: PortalDocument[] = [...ownStatements, ...letters.filter((l) => l.lpId === m.lpId)]
      .flatMap((d) => (d.publishedAt ? [{ id: d.id, kind: d.kind, title: d.title, period: d.period, vehicleName: d.vehicleName, publishedAt: d.publishedAt }] : []))
      .sort((a, b) => b.period.localeCompare(a.period) || a.kind.localeCompare(b.kind) || b.publishedAt.getTime() - a.publishedAt.getTime());
    const notices: PortalNotice[] = ownFlows.map((f) => ({
      id: f.id,
      kind: f.kind,
      status: f.status,
      amount: f.amount,
      currency: f.currency,
      vehicleName: f.vehicleName,
      flowDate: f.flowDate,
      dueDate: f.dueDate,
      noticeSentAt: f.noticeSentAt,
      note: f.note,
    }));
    return { lpId: m.lpId, lpName: m.lpName, managerName: m.managerName, available, vehicles: vehicleRows, documents, notices };
  });
}

export type PortalReport = {
  id: string;
  workspaceId: string;
  managerName: string;
  kind: ReportKind;
  title: string;
  period: string;
  body: string;
  figures: ReportFigures;
  vehicleName: string;
  currency: string;
  publishedAt: Date;
};

/**
 * A published report this user may download: their own statement, or a letter for a vehicle
 * one of their LP rows committed to, while the manager's plan includes LP reporting. Null
 * otherwise, so callers answer with a generic not-found.
 */
export async function findPortalReport(userId: string, reportId: string): Promise<PortalReport | null> {
  const db = getDb();
  const [report] = await db
    .select({
      id: lpReports.id,
      workspaceId: lpReports.workspaceId,
      managerName: workspaces.name,
      subscription: subscriptions,
      kind: lpReports.kind,
      title: lpReports.title,
      period: lpReports.period,
      body: lpReports.body,
      figures: lpReports.figures,
      vehicleId: lpReports.vehicleId,
      vehicleName: vehicles.name,
      currency: vehicles.currency,
      lpId: lpReports.lpId,
      publishedAt: lpReports.publishedAt,
    })
    .from(lpReports)
    .innerJoin(workspaces, eq(workspaces.id, lpReports.workspaceId))
    .innerJoin(vehicles, and(eq(vehicles.id, lpReports.vehicleId), eq(vehicles.workspaceId, lpReports.workspaceId)))
    .leftJoin(subscriptions, eq(subscriptions.workspaceId, lpReports.workspaceId))
    .where(and(eq(lpReports.id, reportId), isNotNull(lpReports.publishedAt)))
    .limit(1);
  if (!report?.publishedAt || !canView(computeAccess(report.subscription), "lp_reporting")) return null;

  const allowed = report.lpId
    ? await db
        .select({ id: lps.id })
        .from(lps)
        .where(and(eq(lps.id, report.lpId), eq(lps.workspaceId, report.workspaceId), eq(lps.userId, userId)))
        .limit(1)
    : report.kind === "quarterly_letter"
      ? await db
          .select({ id: lps.id })
          .from(lpCommitments)
          .innerJoin(lps, eq(lps.id, lpCommitments.lpId))
          .where(and(eq(lpCommitments.vehicleId, report.vehicleId), eq(lps.workspaceId, report.workspaceId), eq(lps.userId, userId)))
          .limit(1)
      : [];
  if (allowed.length === 0) return null;

  return {
    id: report.id,
    workspaceId: report.workspaceId,
    managerName: report.managerName,
    kind: report.kind,
    title: report.title,
    period: report.period,
    body: report.body,
    figures: report.figures,
    vehicleName: report.vehicleName,
    currency: report.currency,
    publishedAt: report.publishedAt,
  };
}
