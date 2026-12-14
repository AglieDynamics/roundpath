import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { applications, evaluationOrders, files } from "@/db/schema";
import { applicationResource } from "@/lib/api/resources";
import type { ApplicationResource } from "@/lib/api/schemas";
import { compareForTriage, type ApplicationStatus } from "./triage-rules";

/** Reads of pitch applications. Every query is scoped to one investor workspace. */

export type ApplicationRow = typeof applications.$inferSelect;
type OrderRef = { id: string; state: (typeof evaluationOrders.$inferSelect)["state"] };

/** Scorecard order states by order id, for listing applications with their scoring progress. */
export async function orderStates(workspaceId: string, orderIds: readonly string[]): Promise<Map<string, OrderRef>> {
  if (orderIds.length === 0) return new Map();
  const rows = await getDb()
    .select({ id: evaluationOrders.id, state: evaluationOrders.state })
    .from(evaluationOrders)
    .where(and(eq(evaluationOrders.workspaceId, workspaceId), inArray(evaluationOrders.id, [...orderIds])));
  return new Map(rows.map((r) => [r.id, r]));
}

export async function findApplication(workspaceId: string, id: string): Promise<ApplicationRow | null> {
  const [row] = await getDb()
    .select()
    .from(applications)
    .where(and(eq(applications.id, id), eq(applications.workspaceId, workspaceId)))
    .limit(1);
  return row ?? null;
}

/** The application as the API and webhooks show it, with its scorecard order's state. */
export async function applicationAsResource(row: ApplicationRow): Promise<ApplicationResource> {
  const orders = await orderStates(row.workspaceId, row.evaluationOrderId ? [row.evaluationOrderId] : []);
  return applicationResource(row, row.evaluationOrderId ? (orders.get(row.evaluationOrderId) ?? null) : null);
}

export async function loadApplicationResource(workspaceId: string, id: string): Promise<ApplicationResource | null> {
  const row = await findApplication(workspaceId, id);
  return row ? applicationAsResource(row) : null;
}

export type TriageRow = Pick<
  ApplicationRow,
  | "id"
  | "companyName"
  | "domain"
  | "founderName"
  | "stage"
  | "sectors"
  | "country"
  | "roundSize"
  | "currency"
  | "oneLiner"
  | "status"
  | "fitScore"
  | "scoringStatus"
  | "outOfThesis"
  | "duplicateOfId"
  | "validation"
  | "channel"
  | "submittedAt"
> & {
  /** Whether the fit score was computed against a thesis; null before the application is scored. */
  thesisSet: boolean | null;
};

/** Applications in the given statuses for the triage list, ranked by fit score (most recent 500). */
export async function listForTriage(workspaceId: string, statuses: readonly ApplicationStatus[]): Promise<TriageRow[]> {
  const rows = await getDb()
    .select({
      id: applications.id,
      companyName: applications.companyName,
      domain: applications.domain,
      founderName: applications.founderName,
      stage: applications.stage,
      sectors: applications.sectors,
      country: applications.country,
      roundSize: applications.roundSize,
      currency: applications.currency,
      oneLiner: applications.oneLiner,
      status: applications.status,
      fitScore: applications.fitScore,
      scoringStatus: applications.scoringStatus,
      outOfThesis: applications.outOfThesis,
      duplicateOfId: applications.duplicateOfId,
      validation: applications.validation,
      channel: applications.channel,
      submittedAt: applications.submittedAt,
      thesisSet: sql<boolean | null>`(${applications.fitBreakdown} ->> 'thesisSet')::boolean`,
    })
    .from(applications)
    .where(and(eq(applications.workspaceId, workspaceId), inArray(applications.status, [...statuses])))
    .orderBy(desc(applications.submittedAt))
    .limit(500);
  return rows.sort(compareForTriage);
}

/** Counts per status, for the view tabs. */
export async function countByStatus(workspaceId: string): Promise<Record<ApplicationStatus, number>> {
  const rows = await getDb()
    .select({ status: applications.status, n: sql<number>`count(*)::int` })
    .from(applications)
    .where(eq(applications.workspaceId, workspaceId))
    .groupBy(applications.status);
  const counts: Record<ApplicationStatus, number> = { new: 0, screening: 0, diligence: 0, more_info_requested: 0, passed: 0, invested: 0 };
  for (const row of rows) counts[row.status] = row.n;
  return counts;
}

export type ApplicationDetail = {
  application: ApplicationRow;
  deck: { id: string; filename: string; sizeBytes: number } | null;
  order: OrderRef & { failureReason: string | null } | null;
  duplicateOf: { id: string; companyName: string; submittedAt: Date } | null;
};

/** Everything the detail page shows for one application. */
export async function loadApplicationDetail(workspaceId: string, id: string): Promise<ApplicationDetail | null> {
  const application = await findApplication(workspaceId, id);
  if (!application) return null;
  const db = getDb();
  const [deck] = application.deckFileId
    ? await db
        .select({ id: files.id, filename: files.filename, sizeBytes: files.sizeBytes })
        .from(files)
        .where(and(eq(files.id, application.deckFileId), eq(files.workspaceId, workspaceId), eq(files.status, "ready")))
        .limit(1)
    : [];
  const [order] = application.evaluationOrderId
    ? await db
        .select({ id: evaluationOrders.id, state: evaluationOrders.state, failureReason: evaluationOrders.failureReason })
        .from(evaluationOrders)
        .where(and(eq(evaluationOrders.id, application.evaluationOrderId), eq(evaluationOrders.workspaceId, workspaceId)))
        .limit(1)
    : [];
  const duplicateOf = application.duplicateOfId ? await findApplication(workspaceId, application.duplicateOfId) : null;
  return {
    application,
    deck: deck ?? null,
    order: order ?? null,
    duplicateOf: duplicateOf ? { id: duplicateOf.id, companyName: duplicateOf.companyName, submittedAt: duplicateOf.submittedAt } : null,
  };
}
