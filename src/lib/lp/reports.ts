import "server-only";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb, type Tx } from "@/db";
import { lpReports, lps, reportSends, reportTemplates, user, vehicles } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { listCompanyUpdates } from "@/lib/portfolio/companies";
import { loadVehicleBooks } from "@/lib/portfolio/fund";
import { computeVehicleMetrics } from "@/lib/portfolio/metrics";
import type { WorkspaceContext } from "@/lib/session";
import { committedBy } from "./capital-account";
import { buildFigures, reportTitle, type BuiltFigures } from "./figures";
import { listCommitments, listLpFlows } from "./lps";
import { periodAsOf, type ReportPeriod } from "./periods";
import { isSendStatus, type SendStatus } from "./rules";
import { DEFAULT_TEMPLATES, renderTemplate, type ReportFigures, type ReportKind } from "./template";

// ---------- templates ----------

export type TemplateState = {
  kind: ReportKind;
  body: string;
  /** False while the workspace uses the default text. */
  saved: boolean;
  updatedAt: Date | null;
  updatedByName: string | null;
};

/** The workspace's letter and statement templates, or the defaults where none is saved. */
export async function loadTemplates(workspaceId: string): Promise<Record<ReportKind, TemplateState>> {
  const rows = await getDb()
    .select({ kind: reportTemplates.kind, body: reportTemplates.body, updatedAt: reportTemplates.updatedAt, updatedByName: user.name })
    .from(reportTemplates)
    .leftJoin(user, eq(user.id, reportTemplates.updatedBy))
    .where(eq(reportTemplates.workspaceId, workspaceId));
  const saved = new Map(rows.map((r) => [r.kind, r]));
  const state = (kind: ReportKind): TemplateState => {
    const row = saved.get(kind);
    return row
      ? { kind, body: row.body, saved: true, updatedAt: row.updatedAt, updatedByName: row.updatedByName }
      : { kind, body: DEFAULT_TEMPLATES[kind], saved: false, updatedAt: null, updatedByName: null };
  };
  return { quarterly_letter: state("quarterly_letter"), capital_account: state("capital_account") };
}

// ---------- figures ----------

export type PeriodFigures = {
  vehicle: { id: string; name: string; currency: string };
  asOf: string;
  built: BuiltFigures;
};

/**
 * The figures a vehicle's reports for `period` would freeze right now: the Fund page metrics
 * as of the period's as-of date, the capital account of every LP committed by that date and
 * the quarter's founder update highlights. Null when the vehicle isn't the workspace's.
 */
export async function loadPeriodFigures(
  ctx: Pick<WorkspaceContext, "workspace">,
  vehicleId: string,
  period: ReportPeriod,
  today: string,
): Promise<PeriodFigures | null> {
  const workspaceId = ctx.workspace.id;
  const asOf = periodAsOf(period, today);
  const books = await loadVehicleBooks(workspaceId, asOf);
  const book = books.find((b) => b.vehicle.id === vehicleId);
  if (!book) return null;

  const [commitments, flows, updates] = await Promise.all([
    listCommitments(workspaceId, { vehicleId }),
    listLpFlows(workspaceId, { vehicleId }),
    listCompanyUpdates(workspaceId, { sincePeriod: period.months[0] }),
  ]);
  const companies = new Map(book.positions.map((p) => [p.id, { id: p.companyId, name: p.companyName }]));
  const held = new Set(book.positions.map((p) => p.companyId));
  const vehicle = { id: book.vehicle.id, name: book.vehicle.name, currency: book.vehicle.currency };

  const built = buildFigures({
    vehicle,
    managerName: ctx.workspace.name,
    period,
    asOf,
    metrics: computeVehicleMetrics(book.input),
    companies,
    lps: committedBy(commitments, asOf).map((c) => ({
      id: c.lpId,
      name: c.lpName,
      commitment: c.amount,
      flows: flows
        .filter((f) => f.lpId === c.lpId)
        .map((f) => ({ kind: f.kind, status: f.status, amount: f.amount, flowDate: f.flowDate, calledOn: f.calledOn, dueDate: f.dueDate })),
    })),
    updates: updates
      .filter((u) => held.has(u.companyId) && u.period <= period.months[2])
      .map((u) => ({ companyId: u.companyId, period: u.period, highlights: u.highlights })),
  });
  return { vehicle, asOf, built };
}

// ---------- generation ----------

/**
 * Locks the vehicles' rows for the rest of the transaction (in id order, so two callers can't
 * deadlock). Generating and publishing a vehicle's reports both take it, so they run one at
 * a time and can't leave two published letters for one quarter.
 */
export async function lockVehicleReports(tx: Tx, workspaceId: string, vehicleIds: readonly string[]): Promise<void> {
  if (vehicleIds.length === 0) return;
  await tx
    .select({ id: vehicles.id })
    .from(vehicles)
    .where(and(eq(vehicles.workspaceId, workspaceId), inArray(vehicles.id, [...vehicleIds])))
    .orderBy(asc(vehicles.id))
    .for("update");
}

export type GenerateOutcome =
  | { ok: true; created: number; replaced: number; keptPublished: number }
  | { ok: false; reason: "no_vehicle" | "no_lps" }
  | { ok: false; reason: "unknown_placeholders"; kind: ReportKind; names: string[] };

/**
 * Generates a vehicle's reports for a quarter: one letter, and one capital account statement
 * per LP with a commitment. Figures and rendered text are frozen into each row; the PDF is
 * rendered from them on demand. Drafts from an earlier run are replaced; published reports
 * stay as they are.
 */
export async function generatePeriodReports(
  ctx: WorkspaceContext,
  vehicleId: string,
  period: ReportPeriod,
  today: string,
): Promise<GenerateOutcome> {
  const workspaceId = ctx.workspace.id;
  const [figures, templates] = await Promise.all([loadPeriodFigures(ctx, vehicleId, period, today), loadTemplates(workspaceId)]);
  if (!figures) return { ok: false, reason: "no_vehicle" };
  if (figures.built.statements.length === 0) return { ok: false, reason: "no_lps" };

  const render = (kind: ReportKind, values: ReportFigures) => renderTemplate(kind, templates[kind].body, values);
  const letter = render("quarterly_letter", figures.built.letter);
  if (letter.unknown.length > 0) return { ok: false, reason: "unknown_placeholders", kind: "quarterly_letter", names: letter.unknown };
  const statements = figures.built.statements.map((s) => ({ ...s, rendered: render("capital_account", s.figures) }));
  const broken = statements.find((s) => s.rendered.unknown.length > 0);
  if (broken) return { ok: false, reason: "unknown_placeholders", kind: "capital_account", names: broken.rendered.unknown };

  const vehicleName = figures.vehicle.name;
  const drafts: (typeof lpReports.$inferInsert)[] = [
    {
      workspaceId,
      vehicleId,
      kind: "quarterly_letter",
      period: period.id,
      lpId: null,
      title: reportTitle("quarterly_letter", vehicleName, period.label, null),
      body: letter.text,
      figures: figures.built.letter,
      createdBy: ctx.user.id,
    },
    ...statements.map((s) => ({
      workspaceId,
      vehicleId,
      kind: "capital_account" as const,
      period: period.id,
      lpId: s.lpId,
      title: reportTitle("capital_account", vehicleName, period.label, s.lpName),
      body: s.rendered.text,
      figures: s.figures,
      createdBy: ctx.user.id,
    })),
  ];

  return getDb().transaction(async (tx) => {
    // One generation or publish per vehicle at a time, so two runs can't both insert a quarter's drafts.
    await lockVehicleReports(tx, workspaceId, [vehicleId]);
    const scope = and(eq(lpReports.workspaceId, workspaceId), eq(lpReports.vehicleId, vehicleId), eq(lpReports.period, period.id));
    const published = await tx
      .select({ kind: lpReports.kind, lpId: lpReports.lpId })
      .from(lpReports)
      .where(and(scope, sql`${lpReports.publishedAt} is not null`));
    const kept = new Set(published.map((p) => `${p.kind}:${p.lpId ?? ""}`));
    const removed = await tx
      .delete(lpReports)
      .where(and(scope, isNull(lpReports.publishedAt)))
      .returning({ id: lpReports.id });
    const fresh = drafts.filter((d) => !kept.has(`${d.kind}:${d.lpId ?? ""}`));
    if (fresh.length > 0) await tx.insert(lpReports).values(fresh);
    const outcome = { created: fresh.length, replaced: removed.length, keptPublished: published.length };
    await recordAudit(
      {
        workspaceId,
        actorType: "user",
        actorId: ctx.user.id,
        action: "lp_report.generate",
        targetType: "vehicle",
        targetId: vehicleId,
        meta: { period: period.id, asOf: figures.asOf, ...outcome },
      },
      tx,
    );
    return { ok: true as const, ...outcome };
  });
}

// ---------- archive ----------

export type SendSummary = { total: number; sent: number; failed: number; queued: number; lastAt: Date | null };

export type ReportRow = {
  id: string;
  kind: ReportKind;
  period: string;
  title: string;
  vehicleId: string;
  vehicleName: string;
  currency: string;
  lpId: string | null;
  lpName: string | null;
  publishedAt: Date | null;
  createdAt: Date;
  sends: SendSummary;
};

export type ReportFilters = { vehicleId?: string; period?: string; kind?: ReportKind; status?: "draft" | "published"; lpId?: string };

const reportColumns = {
  id: lpReports.id,
  kind: lpReports.kind,
  period: lpReports.period,
  title: lpReports.title,
  vehicleId: lpReports.vehicleId,
  vehicleName: vehicles.name,
  currency: vehicles.currency,
  lpId: lpReports.lpId,
  lpName: lps.name,
  publishedAt: lpReports.publishedAt,
  createdAt: lpReports.createdAt,
};

async function sendSummaries(reportIds: string[]): Promise<Map<string, SendSummary>> {
  if (reportIds.length === 0) return new Map();
  const rows = await getDb()
    .select({
      reportId: reportSends.reportId,
      status: reportSends.status,
      n: sql<number>`count(*)::int`,
      lastAt: sql<Date | null>`max(${reportSends.sentAt})`.mapWith(reportSends.sentAt),
    })
    .from(reportSends)
    .where(inArray(reportSends.reportId, reportIds))
    .groupBy(reportSends.reportId, reportSends.status);
  const out = new Map<string, SendSummary>();
  for (const row of rows) {
    const summary = out.get(row.reportId) ?? { total: 0, sent: 0, failed: 0, queued: 0, lastAt: null };
    summary.total += row.n;
    if (isSendStatus(row.status)) summary[row.status] += row.n;
    if (row.lastAt && (!summary.lastAt || row.lastAt > summary.lastAt)) summary.lastAt = row.lastAt;
    out.set(row.reportId, summary);
  }
  return out;
}

const EMPTY_SENDS: SendSummary = { total: 0, sent: 0, failed: 0, queued: 0, lastAt: null };

/** The report archive, newest quarter first, then letters before statements and LPs by name. */
export async function listReports(workspaceId: string, filters: ReportFilters = {}): Promise<ReportRow[]> {
  const rows = await getDb()
    .select(reportColumns)
    .from(lpReports)
    .innerJoin(vehicles, and(eq(vehicles.id, lpReports.vehicleId), eq(vehicles.workspaceId, workspaceId)))
    .leftJoin(lps, and(eq(lps.id, lpReports.lpId), eq(lps.workspaceId, workspaceId)))
    .where(
      and(
        eq(lpReports.workspaceId, workspaceId),
        filters.vehicleId ? eq(lpReports.vehicleId, filters.vehicleId) : undefined,
        filters.period ? eq(lpReports.period, filters.period) : undefined,
        filters.kind ? eq(lpReports.kind, filters.kind) : undefined,
        filters.lpId ? eq(lpReports.lpId, filters.lpId) : undefined,
        filters.status === "draft" ? isNull(lpReports.publishedAt) : undefined,
        filters.status === "published" ? sql`${lpReports.publishedAt} is not null` : undefined,
      ),
    )
    .orderBy(desc(lpReports.period), asc(vehicles.name), asc(lpReports.kind), asc(lps.name));
  const sends = await sendSummaries(rows.map((r) => r.id));
  return rows.map((row) => ({ ...row, sends: sends.get(row.id) ?? EMPTY_SENDS }));
}

/** Quarters that have reports, newest first, for the archive filter. */
export async function listReportPeriods(workspaceId: string): Promise<string[]> {
  const rows = await getDb()
    .selectDistinct({ period: lpReports.period })
    .from(lpReports)
    .where(eq(lpReports.workspaceId, workspaceId))
    .orderBy(desc(lpReports.period));
  return rows.map((r) => r.period);
}

export type ReportDetail = Omit<ReportRow, "sends"> & {
  body: string;
  figures: ReportFigures;
  lpEmail: string | null;
};

/** One of the workspace's reports with its frozen text and figures, or null when the id isn't theirs. */
export async function findReport(workspaceId: string, reportId: string): Promise<ReportDetail | null> {
  const [row] = await getDb()
    .select({ ...reportColumns, body: lpReports.body, figures: lpReports.figures, lpEmail: lps.email })
    .from(lpReports)
    .innerJoin(vehicles, and(eq(vehicles.id, lpReports.vehicleId), eq(vehicles.workspaceId, workspaceId)))
    .leftJoin(lps, and(eq(lps.id, lpReports.lpId), eq(lps.workspaceId, workspaceId)))
    .where(and(eq(lpReports.id, reportId), eq(lpReports.workspaceId, workspaceId)))
    .limit(1);
  return row ?? null;
}

export type SendRow = {
  id: string;
  reportId: string;
  reportTitle: string;
  lpId: string;
  lpName: string;
  email: string;
  status: SendStatus;
  error: string | null;
  sentAt: Date;
};

/** The send log, newest first: one report's, or the workspace's latest `limit` sends. */
export async function listSends(workspaceId: string, filter: { reportId?: string; limit?: number } = {}): Promise<SendRow[]> {
  const rows = await getDb()
    .select({
      id: reportSends.id,
      reportId: reportSends.reportId,
      reportTitle: lpReports.title,
      lpId: reportSends.lpId,
      lpName: lps.name,
      email: reportSends.email,
      status: reportSends.status,
      error: reportSends.error,
      sentAt: reportSends.sentAt,
    })
    .from(reportSends)
    .innerJoin(lpReports, and(eq(lpReports.id, reportSends.reportId), eq(lpReports.workspaceId, workspaceId)))
    .innerJoin(lps, and(eq(lps.id, reportSends.lpId), eq(lps.workspaceId, workspaceId)))
    .where(filter.reportId ? eq(reportSends.reportId, filter.reportId) : undefined)
    .orderBy(desc(reportSends.sentAt), asc(lps.name))
    .limit(filter.limit ?? 500);
  return rows.map((row) => ({ ...row, status: isSendStatus(row.status) ? row.status : "failed" }));
}
