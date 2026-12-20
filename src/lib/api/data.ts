import "server-only";
import { and, desc, eq, gte, inArray, lte, sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import { getDb } from "@/db";
import { applications, companyUpdates, deals, marks, portfolioCompanies, positions, theses, vehicles } from "@/db/schema";
import { orderStates } from "@/lib/intake/applications";
import { getCountryData } from "@/lib/intake/countries";
import { canonicalCountry, readWebsite } from "@/lib/intake/fields";
import { enqueueHubspotDealSync } from "@/lib/integrations/hubspot/jobs";
import { emitWebhookEvent } from "@/lib/webhooks/emit";
import { emitPositionMarked } from "@/lib/webhooks/portfolio-events";
import { auditAs, type Actor } from "./actor";
import { ApiError } from "./errors";
import { beforeRow, cursorAnchor } from "./keyset";
import { toPage } from "./pagination";
import { applicationResource, companyUpdateResource, dealResource, markResource, positionResource, thesisResource } from "./resources";
import type {
  ApplicationResource,
  CompanyUpdateResource,
  DealResource,
  MarkResource,
  PositionResource,
  ThesisResource,
  applicationListQuerySchema,
  dealCreateSchema,
  dealListQuerySchema,
  markCreateSchema,
  positionCreateSchema,
  positionListQuerySchema,
  thesisInputSchema,
} from "./schemas";
import type { pageQuerySchema } from "./pagination";

/**
 * Reads and writes behind the public API. Every function takes the workspace the API key acts
 * on and scopes every query to it; ids from other workspaces are simply not found.
 */

type Page<T> = { data: T[]; nextCursor: string | null };

// ---------- applications ----------

export async function listApplications(
  workspaceId: string,
  query: z.output<typeof applicationListQuerySchema>,
): Promise<Page<ApplicationResource>> {
  const anchor = await cursorAnchor(query.cursor, applications, applications.id, applications.workspaceId, workspaceId);
  const where: SQL[] = [eq(applications.workspaceId, workspaceId)];
  if (query.status) where.push(eq(applications.status, query.status));
  if (query.scoreMin !== undefined) where.push(gte(applications.fitScore, query.scoreMin));
  if (query.scoreMax !== undefined) where.push(lte(applications.fitScore, query.scoreMax));
  if (query.stage) where.push(eq(applications.stage, query.stage));
  if (query.sector) where.push(sql`${query.sector} = any(${applications.sectors})`);
  if (query.submittedAfter) where.push(gte(applications.submittedAt, new Date(`${query.submittedAfter}T00:00:00Z`)));
  if (query.submittedBefore) {
    where.push(sql`${applications.submittedAt} < (${query.submittedBefore}::date + 1)::timestamp at time zone 'UTC'`);
  }
  if (anchor) where.push(beforeRow(applications, applications.submittedAt, applications.id, anchor));

  const rows = await getDb()
    .select()
    .from(applications)
    .where(and(...where))
    .orderBy(desc(applications.submittedAt), desc(applications.id))
    .limit(query.limit + 1);
  const orders = await orderStates(
    workspaceId,
    rows.flatMap((r) => (r.evaluationOrderId ? [r.evaluationOrderId] : [])),
  );
  return toPage(
    rows.map((r) => applicationResource(r, r.evaluationOrderId ? (orders.get(r.evaluationOrderId) ?? null) : null)),
    query.limit,
  );
}

// ---------- thesis ----------

export async function getThesis(workspaceId: string): Promise<ThesisResource> {
  const [row] = await getDb().select().from(theses).where(eq(theses.workspaceId, workspaceId)).limit(1);
  return thesisResource(row ?? null);
}

/** Replaces the thesis. Countries are matched to the directory's spelling so scoring compares them exactly. */
export async function putThesis(
  workspaceId: string,
  input: z.output<typeof thesisInputSchema>,
  actor: Actor,
): Promise<ThesisResource> {
  const { countries } = await getCountryData();
  const values = { ...input, countries: [...new Set(input.countries.map((c) => canonicalCountry(c, countries)))] };
  const row = await getDb().transaction(async (tx) => {
    const [saved] = await tx
      .insert(theses)
      .values({ workspaceId, ...values })
      .onConflictDoUpdate({ target: theses.workspaceId, set: values })
      .returning();
    await auditAs(actor, { workspaceId, action: "thesis.update", targetType: "thesis", targetId: workspaceId, meta: { via: "api" } }, tx);
    return saved;
  });
  return thesisResource(row ?? null);
}

// ---------- deals ----------

export async function listDeals(workspaceId: string, query: z.output<typeof dealListQuerySchema>): Promise<Page<DealResource>> {
  const anchor = await cursorAnchor(query.cursor, deals, deals.id, deals.workspaceId, workspaceId);
  const where: SQL[] = [eq(deals.workspaceId, workspaceId)];
  if (query.stage) where.push(eq(deals.stage, query.stage));
  if (anchor) where.push(beforeRow(deals, deals.createdAt, deals.id, anchor));
  const rows = await getDb()
    .select()
    .from(deals)
    .where(and(...where))
    .orderBy(desc(deals.createdAt), desc(deals.id))
    .limit(query.limit + 1);
  return toPage(rows.map(dealResource), query.limit);
}

/** Adds a deal to the end of its column, sourced "api", and sends deal.stage_changed. */
export async function createDeal(workspaceId: string, input: z.output<typeof dealCreateSchema>, actor: Actor): Promise<DealResource> {
  const domain = input.website ? (readWebsite(input.website)?.domain ?? null) : null;
  const row = await getDb().transaction(async (tx) => {
    const [{ max } = { max: 0 }] = await tx
      .select({ max: sql<number>`coalesce(max(${deals.position}), 0)::int` })
      .from(deals)
      .where(and(eq(deals.workspaceId, workspaceId), eq(deals.stage, input.stage)));
    const [created] = await tx
      .insert(deals)
      .values({
        workspaceId,
        companyName: input.companyName,
        website: input.website ?? null,
        domain,
        stage: input.stage,
        position: max + 1,
        companyStage: input.companyStage ?? null,
        sectors: input.sectors,
        country: input.country ?? null,
        roundSize: input.roundSize ?? null,
        currency: input.currency,
        source: "api",
        nextStep: input.nextStep ?? null,
        dueDate: input.dueDate ?? null,
        notes: input.notes ?? null,
      })
      .returning();
    if (!created) throw new Error("Deal insert returned no row");
    await auditAs(actor, { workspaceId, action: "deal.create", targetType: "deal", targetId: created.id, meta: { source: "api" } }, tx);
    return created;
  });
  const resource = dealResource(row);
  await emitWebhookEvent(workspaceId, "deal.stage_changed", { deal: resource, previousStage: null });
  await enqueueHubspotDealSync(workspaceId, row.id);
  return resource;
}

// ---------- positions and marks ----------

async function marksFor(positionIds: readonly string[]): Promise<Map<string, (typeof marks.$inferSelect)[]>> {
  const byPosition = new Map<string, (typeof marks.$inferSelect)[]>();
  if (positionIds.length === 0) return byPosition;
  const rows = await getDb()
    .select()
    .from(marks)
    .where(inArray(marks.positionId, [...positionIds]))
    .orderBy(desc(marks.markedOn), desc(marks.createdAt));
  for (const row of rows) byPosition.set(row.positionId, [...(byPosition.get(row.positionId) ?? []), row]);
  return byPosition;
}

export async function listPositions(
  workspaceId: string,
  query: z.output<typeof positionListQuerySchema>,
): Promise<Page<PositionResource>> {
  const anchor = await cursorAnchor(query.cursor, positions, positions.id, positions.workspaceId, workspaceId);
  const where: SQL[] = [eq(positions.workspaceId, workspaceId)];
  if (query.companyId) where.push(eq(positions.companyId, query.companyId));
  if (query.vehicleId) where.push(eq(positions.vehicleId, query.vehicleId));
  if (anchor) where.push(beforeRow(positions, positions.createdAt, positions.id, anchor));
  const rows = await getDb()
    .select({ position: positions, companyName: portfolioCompanies.name })
    .from(positions)
    .innerJoin(portfolioCompanies, eq(portfolioCompanies.id, positions.companyId))
    .where(and(...where))
    .orderBy(desc(positions.createdAt), desc(positions.id))
    .limit(query.limit + 1);
  const history = await marksFor(rows.map((r) => r.position.id));
  return toPage(
    rows.map((r) => positionResource(r.position, r.companyName, history.get(r.position.id) ?? [])),
    query.limit,
  );
}

/** Records a holding in one of the workspace's vehicles and companies. */
export async function createPosition(
  workspaceId: string,
  input: z.output<typeof positionCreateSchema>,
  actor: Actor,
): Promise<PositionResource> {
  const db = getDb();
  const [[vehicle], [company]] = await Promise.all([
    db.select({ id: vehicles.id }).from(vehicles).where(and(eq(vehicles.id, input.vehicleId), eq(vehicles.workspaceId, workspaceId))).limit(1),
    db
      .select({ id: portfolioCompanies.id, name: portfolioCompanies.name })
      .from(portfolioCompanies)
      .where(and(eq(portfolioCompanies.id, input.companyId), eq(portfolioCompanies.workspaceId, workspaceId)))
      .limit(1),
  ]);
  const missing = [
    ...(vehicle ? [] : [{ field: "vehicleId", message: "No vehicle with this id in the workspace" }]),
    ...(company ? [] : [{ field: "companyId", message: "No company with this id in the workspace" }]),
  ];
  if (missing.length > 0 || !company) throw new ApiError("validation_failed", "Some fields need changes.", missing);

  const row = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(positions)
      .values({
        workspaceId,
        vehicleId: input.vehicleId,
        companyId: input.companyId,
        instrument: input.instrument,
        currency: input.currency,
        investedOn: input.investedOn,
        cost: input.cost,
        fxRate: input.fxRate,
        ownershipPct: input.ownershipPct ?? null,
        shares: input.shares ?? null,
        valuationCap: input.valuationCap ?? null,
        discountPct: input.discountPct ?? null,
        interestPct: input.interestPct ?? null,
        maturityOn: input.maturityOn ?? null,
        notes: input.notes ?? null,
      })
      .returning();
    if (!created) throw new Error("Position insert returned no row");
    await auditAs(actor, { workspaceId, action: "position.create", targetType: "position", targetId: created.id, meta: { via: "api" } }, tx);
    return created;
  });
  return positionResource(row, company.name, []);
}

/** Appends a mark (marks are never overwritten) and sends position.marked. */
export async function addMark(
  workspaceId: string,
  positionId: string,
  input: z.output<typeof markCreateSchema>,
  actor: Actor,
): Promise<MarkResource> {
  const db = getDb();
  const [position] = await db
    .select({ id: positions.id })
    .from(positions)
    .where(and(eq(positions.id, positionId), eq(positions.workspaceId, workspaceId)))
    .limit(1);
  if (!position) throw new ApiError("not_found", "Position not found.");

  const mark = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(marks)
      .values({ positionId, markedOn: input.markedOn, value: input.value, method: input.method, fxRate: input.fxRate, note: input.note ?? null })
      .returning();
    if (!created) throw new Error("Mark insert returned no row");
    await auditAs(
      actor,
      { workspaceId, action: "position.mark", targetType: "position", targetId: positionId, meta: { markId: created.id, value: input.value, method: input.method } },
      tx,
    );
    return created;
  });
  await emitPositionMarked(workspaceId, positionId, mark.id);
  return markResource(mark);
}

// ---------- company updates ----------

export async function listCompanyUpdates(
  workspaceId: string,
  companyId: string,
  query: z.output<typeof pageQuerySchema>,
): Promise<Page<CompanyUpdateResource>> {
  const db = getDb();
  const [company] = await db
    .select({ id: portfolioCompanies.id })
    .from(portfolioCompanies)
    .where(and(eq(portfolioCompanies.id, companyId), eq(portfolioCompanies.workspaceId, workspaceId)))
    .limit(1);
  if (!company) throw new ApiError("not_found", "Company not found.");
  // Updates have no workspace column: the cursor is checked against this company instead.
  const anchor = await cursorAnchor(query.cursor, companyUpdates, companyUpdates.id, companyUpdates.companyId, companyId);
  const where: SQL[] = [eq(companyUpdates.companyId, companyId)];
  if (anchor) where.push(beforeRow(companyUpdates, companyUpdates.submittedAt, companyUpdates.id, anchor));
  const rows = await db
    .select()
    .from(companyUpdates)
    .where(and(...where))
    .orderBy(desc(companyUpdates.submittedAt), desc(companyUpdates.id))
    .limit(query.limit + 1);
  return toPage(rows.map(companyUpdateResource), query.limit);
}
