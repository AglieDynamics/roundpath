import "server-only";
import { and, asc, count, desc, eq, gte, lt, notInArray } from "drizzle-orm";
import { getDb, type Tx } from "@/db";
import { companies, evaluationOrders, evaluations, files, orderFiles, scoreOverrides } from "@/db/schema";
import { currentRound } from "@/lib/raise/add-investors";
import { isCurrency, type EvaluationPrefill } from "./figures-form";
import { inputStageFor } from "./inputs";
import { calendarMonth, STATES_OUTSIDE_ALLOWANCE } from "./tiers";
import { toEvaluationView, type EvaluationRow, type EvaluationView, type ViewOptions } from "./view";

/** Evaluate reads. Every query that starts from a workspace is scoped to it. */

export type OrderRow = typeof evaluationOrders.$inferSelect;

export type OrderSummary = Pick<
  OrderRow,
  "id" | "tier" | "state" | "source" | "companyName" | "createdAt" | "releasedAt" | "failureReason" | "paidAt" | "priceCents"
>;

export async function listOrders(workspaceId: string): Promise<OrderSummary[]> {
  return getDb()
    .select({
      id: evaluationOrders.id,
      tier: evaluationOrders.tier,
      state: evaluationOrders.state,
      source: evaluationOrders.source,
      companyName: evaluationOrders.companyName,
      createdAt: evaluationOrders.createdAt,
      releasedAt: evaluationOrders.releasedAt,
      failureReason: evaluationOrders.failureReason,
      paidAt: evaluationOrders.paidAt,
      priceCents: evaluationOrders.priceCents,
    })
    .from(evaluationOrders)
    .where(eq(evaluationOrders.workspaceId, workspaceId))
    .orderBy(desc(evaluationOrders.createdAt));
}

export async function getOrder(workspaceId: string, orderId: string): Promise<OrderRow | null> {
  const [order] = await getDb()
    .select()
    .from(evaluationOrders)
    .where(and(eq(evaluationOrders.id, orderId), eq(evaluationOrders.workspaceId, workspaceId)))
    .limit(1);
  return order ?? null;
}

export type OrderMaterial = {
  fileId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  status: string;
  storageKey: string;
  role: string;
};

/** The files attached to an order, limited to files of the order's own workspace. */
export async function orderMaterial(orderId: string, workspaceId: string): Promise<OrderMaterial[]> {
  return getDb()
    .select({
      fileId: files.id,
      fileName: files.filename,
      contentType: files.contentType,
      sizeBytes: files.sizeBytes,
      status: files.status,
      storageKey: files.storageKey,
      role: orderFiles.role,
    })
    .from(orderFiles)
    .innerJoin(files, and(eq(files.id, orderFiles.fileId), eq(files.workspaceId, workspaceId)))
    .where(eq(orderFiles.orderId, orderId))
    .orderBy(asc(orderFiles.createdAt));
}

export async function latestEvaluation(orderId: string): Promise<EvaluationRow | null> {
  const [row] = await getDb()
    .select()
    .from(evaluations)
    .where(eq(evaluations.orderId, orderId))
    .orderBy(desc(evaluations.version))
    .limit(1);
  return row ?? null;
}

/** When the first (AI) draft of an order was written, or null before it. */
export async function firstDraftAt(orderId: string): Promise<Date | null> {
  const [row] = await getDb()
    .select({ createdAt: evaluations.createdAt })
    .from(evaluations)
    .where(eq(evaluations.orderId, orderId))
    .orderBy(asc(evaluations.version))
    .limit(1);
  return row?.createdAt ?? null;
}

/** The latest evaluation of an order with reviewer overrides applied, or null before the first draft. */
export async function evaluationViewFor(orderId: string, options: ViewOptions = {}): Promise<EvaluationView | null> {
  const row = await latestEvaluation(orderId);
  if (!row) return null;
  const overrides = await getDb()
    .select({
      dimension: scoreOverrides.dimension,
      subScore: scoreOverrides.subScore,
      fromScore: scoreOverrides.fromScore,
      toScore: scoreOverrides.toScore,
      reason: scoreOverrides.reason,
      gate: scoreOverrides.gate,
      createdAt: scoreOverrides.createdAt,
    })
    .from(scoreOverrides)
    .where(eq(scoreOverrides.orderId, orderId));
  return toEvaluationView(row, overrides, options);
}

/**
 * Pro orders covered by the Founder Pro allowance in the calendar month containing `now`.
 * Failed and withdrawn orders don't count. Pass a transaction to count under a lock.
 */
export async function includedProOrdersThisMonth(workspaceId: string, now: Date, tx?: Tx): Promise<number> {
  const { start, end } = calendarMonth(now);
  const [row] = await (tx ?? getDb())
    .select({ n: count() })
    .from(evaluationOrders)
    .where(
      and(
        eq(evaluationOrders.workspaceId, workspaceId),
        eq(evaluationOrders.tier, "pro"),
        eq(evaluationOrders.includedInPlan, true),
        gte(evaluationOrders.createdAt, start),
        lt(evaluationOrders.createdAt, end),
        notInArray(evaluationOrders.state, [...STATES_OUTSIDE_ALLOWANCE]),
      ),
    );
  return row?.n ?? 0;
}

/** The new-evaluation form starts from the company and its open round, when the workspace has them. */
export async function evaluationPrefill(workspaceId: string, workspaceName: string): Promise<EvaluationPrefill> {
  const [[company], round] = await Promise.all([
    getDb().select({ name: companies.name, stage: companies.stage }).from(companies).where(eq(companies.workspaceId, workspaceId)).limit(1),
    currentRound(workspaceId),
  ]);
  return {
    company: company?.name ?? workspaceName,
    stage: inputStageFor(round?.stage ?? company?.stage ?? "seed"),
    currency: round && isCurrency(round.currency) ? round.currency : "EUR",
    roundSize: round?.targetAmount ?? null,
  };
}
