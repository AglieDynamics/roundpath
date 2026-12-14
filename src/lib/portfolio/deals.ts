import "server-only";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { getDb, type Tx } from "@/db";
import { auditEvents, dealDocuments, deals, diligenceItems, files, icMemos, listings, user, workspaceMembers } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { canUse } from "@/lib/entitlements";
import { toCsv } from "@/lib/raise/csv";
import { hasRole, type WorkspaceContext } from "@/lib/session";
import { COMPANY_STAGE_LABEL, DEAL_STAGE_LABEL, DEAL_STAGES, type CompanyStage, type DealStage } from "@/lib/taxonomy";
import { placeInColumn } from "./deals-board";
import { DEAL_SOURCE_LABEL, DEAL_SOURCES, planDealMove, type DealSource } from "./deals-rules";
import { DEFAULT_DILIGENCE_ITEMS } from "./diligence-rules";
import { emitDealStageChanged } from "@/lib/webhooks/portfolio-events";
import { enqueueHubspotDealSync } from "@/lib/integrations/hubspot/jobs";

/** Data access for the deal pipeline. Every query is scoped to one investor workspace. */

/** Members with full Portfolio access change deals; viewers and read-only workspaces can't. */
export function canEditDeals(ctx: WorkspaceContext): boolean {
  return canUse(ctx.access, "portfolio") && hasRole(ctx, "member");
}

const DEAL_AUDIT = { create: "deal.create", stageChange: "deal.stage_change" } as const;

export type DealCard = {
  id: string;
  companyName: string;
  companyStage: CompanyStage | null;
  sectors: string[];
  country: string | null;
  roundSize: number | null;
  currency: string;
  stage: DealStage;
  source: DealSource;
  fitScore: number | null;
  applicationId: string | null;
  ownerId: string | null;
  ownerName: string | null;
  nextStep: string | null;
  dueDate: string | null;
};

const cardColumns = {
  id: deals.id,
  companyName: deals.companyName,
  companyStage: deals.companyStage,
  sectors: deals.sectors,
  country: deals.country,
  roundSize: deals.roundSize,
  currency: deals.currency,
  stage: deals.stage,
  source: deals.source,
  fitScore: deals.fitScore,
  applicationId: deals.applicationId,
  ownerId: deals.ownerId,
  ownerName: user.name,
  nextStep: deals.nextStep,
  dueDate: deals.dueDate,
};

/** Every deal in the workspace, in board order. */
export async function loadDealCards(workspaceId: string): Promise<DealCard[]> {
  return getDb()
    .select(cardColumns)
    .from(deals)
    .leftJoin(user, eq(user.id, deals.ownerId))
    .where(eq(deals.workspaceId, workspaceId))
    .orderBy(asc(deals.position), asc(deals.createdAt));
}

/** True when the user belongs to the workspace, so they can own or be assigned its deals. */
export async function isWorkspaceMember(workspaceId: string, userId: string): Promise<boolean> {
  const [row] = await getDb()
    .select({ userId: workspaceMembers.userId })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)))
    .limit(1);
  return row !== undefined;
}

export async function insertDefaultChecklist(tx: Tx, dealId: string): Promise<void> {
  await tx.insert(diligenceItems).values(DEFAULT_DILIGENCE_ITEMS.map((label, i) => ({ dealId, label, position: i + 1 })));
}

export type NewDealValues = Omit<typeof deals.$inferInsert, "id" | "workspaceId" | "stage" | "position" | "createdBy" | "createdAt" | "updatedAt">;

/**
 * Adds a deal to the end of Inbound with the default diligence checklist, and audits it.
 * Runs inside the caller's transaction.
 */
export async function insertDeal(tx: Tx, ctx: WorkspaceContext, values: NewDealValues): Promise<string> {
  const workspaceId = ctx.workspace.id;
  const [{ maxPosition } = { maxPosition: 0 }] = await tx
    .select({ maxPosition: sql<number>`coalesce(max(${deals.position}), 0)::int` })
    .from(deals)
    .where(and(eq(deals.workspaceId, workspaceId), eq(deals.stage, "inbound")));
  const [created] = await tx
    .insert(deals)
    .values({ ...values, workspaceId, stage: "inbound", position: maxPosition + 1, createdBy: ctx.user.id })
    .returning({ id: deals.id });
  const dealId = created!.id;
  await insertDefaultChecklist(tx, dealId);
  await recordAudit(
    {
      workspaceId,
      actorType: "user",
      actorId: ctx.user.id,
      action: DEAL_AUDIT.create,
      targetType: "deal",
      targetId: dealId,
      meta: { source: values.source ?? "manual" },
    },
    tx,
  );
  return dealId;
}

export type MoveDealResult = "moved" | "missing" | "needs_reason";

/**
 * Moves a deal to a stage and a place in that column (`index` among the other cards; null
 * appends). A real stage change is audited and sends deal.stage_changed; Passed records when and why.
 */
export async function moveDeal(
  ctx: WorkspaceContext,
  input: { id: string; to: DealStage; index: number | null; passReason: string | null },
): Promise<MoveDealResult> {
  const workspaceId = ctx.workspace.id;
  const outcome = await getDb().transaction(async (tx): Promise<{ result: MoveDealResult; from: DealStage | null }> => {
    const [deal] = await tx
      .select({ id: deals.id, stage: deals.stage })
      .from(deals)
      .where(and(eq(deals.id, input.id), eq(deals.workspaceId, workspaceId)))
      .for("update")
      .limit(1);
    if (!deal) return { result: "missing", from: null };

    const plan = planDealMove(deal.stage, input.to, input.passReason, new Date());
    if (plan.kind === "needs_reason") return { result: "needs_reason", from: null };
    if (plan.kind === "move") {
      await tx.update(deals).set(plan.update).where(eq(deals.id, deal.id));
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: DEAL_AUDIT.stageChange,
          targetType: "deal",
          targetId: deal.id,
          meta: { from: deal.stage, to: input.to },
        },
        tx,
      );
    }

    const others = await tx
      .select({ id: deals.id })
      .from(deals)
      .where(and(eq(deals.workspaceId, workspaceId), eq(deals.stage, input.to), ne(deals.id, deal.id)))
      .orderBy(asc(deals.position), asc(deals.createdAt));
    const ordered = placeInColumn(
      others.map((o) => o.id),
      deal.id,
      input.index,
    );
    await tx
      .update(deals)
      .set({
        position: sql`case ${sql.join(
          ordered.map((id, i) => sql`when ${deals.id} = ${id} then ${i + 1}::int`),
          sql` `,
        )} else ${deals.position} end`,
      })
      .where(and(eq(deals.workspaceId, workspaceId), inArray(deals.id, ordered)));
    return { result: "moved", from: plan.kind === "move" ? deal.stage : null };
  });
  if (outcome.from) {
    await emitDealStageChanged(workspaceId, input.id, outcome.from);
    await enqueueHubspotDealSync(workspaceId, input.id);
  }
  return outcome.result;
}

export type DealDetail = typeof deals.$inferSelect & {
  ownerName: string | null;
  /** The founder's listing this deal came from, while it is still published. */
  listing: { published: boolean; hasDeck: boolean } | null;
};

export async function loadDeal(workspaceId: string, dealId: string): Promise<DealDetail | null> {
  const [row] = await getDb()
    .select({
      deal: deals,
      ownerName: user.name,
      listingPublished: listings.published,
      listingDeckId: listings.deckId,
    })
    .from(deals)
    .leftJoin(user, eq(user.id, deals.ownerId))
    .leftJoin(listings, eq(listings.workspaceId, deals.sourceListingWorkspaceId))
    .where(and(eq(deals.id, dealId), eq(deals.workspaceId, workspaceId)))
    .limit(1);
  if (!row) return null;
  return {
    ...row.deal,
    ownerName: row.ownerName,
    listing:
      row.deal.sourceListingWorkspaceId && row.listingPublished !== null
        ? { published: row.listingPublished, hasDeck: row.listingDeckId !== null }
        : null,
  };
}

export type DealDocument = {
  id: string;
  label: string;
  fileId: string;
  filename: string;
  sizeBytes: number;
  createdAt: Date;
  uploadedBy: string | null;
};

export async function loadDealDocuments(workspaceId: string, dealId: string): Promise<DealDocument[]> {
  return getDb()
    .select({
      id: dealDocuments.id,
      label: dealDocuments.label,
      fileId: files.id,
      filename: files.filename,
      sizeBytes: files.sizeBytes,
      createdAt: dealDocuments.createdAt,
      uploadedBy: user.name,
    })
    .from(dealDocuments)
    .innerJoin(deals, and(eq(deals.id, dealDocuments.dealId), eq(deals.workspaceId, workspaceId)))
    .innerJoin(files, and(eq(files.id, dealDocuments.fileId), eq(files.workspaceId, workspaceId), eq(files.status, "ready")))
    .leftJoin(user, eq(user.id, dealDocuments.createdBy))
    .where(eq(dealDocuments.dealId, dealId))
    .orderBy(desc(dealDocuments.createdAt));
}

export type DiligenceItem = {
  id: string;
  label: string;
  note: string | null;
  signedBy: string | null;
  signedByName: string | null;
  signedAt: Date | null;
};

export async function loadDiligence(workspaceId: string, dealId: string): Promise<DiligenceItem[]> {
  return getDb()
    .select({
      id: diligenceItems.id,
      label: diligenceItems.label,
      note: diligenceItems.note,
      signedBy: diligenceItems.signedBy,
      signedByName: user.name,
      signedAt: diligenceItems.signedAt,
    })
    .from(diligenceItems)
    .innerJoin(deals, and(eq(deals.id, diligenceItems.dealId), eq(deals.workspaceId, workspaceId)))
    .leftJoin(user, eq(user.id, diligenceItems.signedBy))
    .where(eq(diligenceItems.dealId, dealId))
    .orderBy(asc(diligenceItems.position), asc(diligenceItems.createdAt));
}

export type IcMemo = { body: string; updatedAt: Date; updatedByName: string | null };

export async function loadMemo(workspaceId: string, dealId: string): Promise<IcMemo | null> {
  const [row] = await getDb()
    .select({ body: icMemos.body, updatedAt: icMemos.updatedAt, updatedByName: user.name })
    .from(icMemos)
    .innerJoin(deals, and(eq(deals.id, icMemos.dealId), eq(deals.workspaceId, workspaceId)))
    .leftJoin(user, eq(user.id, icMemos.updatedBy))
    .where(eq(icMemos.dealId, dealId))
    .limit(1);
  return row ?? null;
}

export type DealHistoryEntry = { id: number; at: Date; actorName: string | null } & (
  | { kind: "created"; source: DealSource | null }
  | { kind: "stage"; from: DealStage; to: DealStage }
);

const stageMeta = z.object({ from: z.enum(DEAL_STAGES), to: z.enum(DEAL_STAGES) });
const createMeta = z.object({ source: z.enum(DEAL_SOURCES) });

/** The deal's creation and stage changes from the audit log, newest first. */
export async function loadDealHistory(workspaceId: string, dealId: string): Promise<DealHistoryEntry[]> {
  const actor = alias(user, "actor");
  const rows = await getDb()
    .select({ id: auditEvents.id, action: auditEvents.action, meta: auditEvents.meta, at: auditEvents.createdAt, actorName: actor.name })
    .from(auditEvents)
    .leftJoin(actor, and(eq(auditEvents.actorType, "user"), eq(actor.id, auditEvents.actorId)))
    .where(
      and(
        eq(auditEvents.workspaceId, workspaceId),
        eq(auditEvents.targetType, "deal"),
        eq(auditEvents.targetId, dealId),
        inArray(auditEvents.action, [DEAL_AUDIT.create, DEAL_AUDIT.stageChange]),
      ),
    )
    .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id));
  return rows.flatMap((r): DealHistoryEntry[] => {
    if (r.action === DEAL_AUDIT.create) {
      const meta = createMeta.safeParse(r.meta);
      return [{ id: r.id, at: r.at, actorName: r.actorName, kind: "created", source: meta.success ? meta.data.source : null }];
    }
    const meta = stageMeta.safeParse(r.meta);
    return meta.success ? [{ id: r.id, at: r.at, actorName: r.actorName, kind: "stage", ...meta.data }] : [];
  });
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** Every deal as CSV, in stage order. */
export async function dealsCsv(workspaceId: string): Promise<string> {
  const rows = await getDb()
    .select({ deal: deals, ownerName: user.name })
    .from(deals)
    .leftJoin(user, eq(user.id, deals.ownerId))
    .where(eq(deals.workspaceId, workspaceId))
    .orderBy(asc(deals.position), asc(deals.createdAt));
  const stageOrder = (stage: DealStage) => DEAL_STAGES.indexOf(stage);
  rows.sort((a, b) => stageOrder(a.deal.stage) - stageOrder(b.deal.stage));
  return toCsv(
    [
      "Company", "Website", "Stage", "Company stage", "Sectors", "Country", "Round size", "Currency", "Source",
      "Fit score", "Owner", "Next step", "Due date", "Pass reason", "Passed at", "Notes", "Stage changed", "Added",
    ],
    rows.map(({ deal: d, ownerName }) => [
      d.companyName, d.website, DEAL_STAGE_LABEL[d.stage], d.companyStage ? COMPANY_STAGE_LABEL[d.companyStage] : null,
      d.sectors.join("; "), d.country, d.roundSize, d.currency, DEAL_SOURCE_LABEL[d.source], d.fitScore, ownerName,
      d.nextStep, d.dueDate, d.passReason, iso(d.passedAt), d.notes, iso(d.stageChangedAt), iso(d.createdAt),
    ]),
  );
}
