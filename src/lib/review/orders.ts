import "server-only";
import { and, asc, desc, eq, gte, inArray, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb, type Tx } from "@/db";
import { evaluationOrders, files, orderMessages, reviewGates, scoreOverrides, user, workspaces } from "@/db/schema";
import { criterion, DIMENSION_IDS, type DimensionId } from "@/lib/evaluate/engine";
import type { GateId } from "@/lib/taxonomy";
import { visibleOrders, type StaffContext } from "./access";
import {
  allGates,
  IN_REVIEW_STATES,
  isConsoleState,
  isInReview,
  orderCustomer,
  RELEASED_STATES,
  type ConsoleState,
  type InReviewState,
  type OrderCustomer,
  type QueueEntry,
} from "./console";
import type { DeliveryClock, GateState } from "./rules";

/**
 * Staff-scoped reads for the reviewer console. Every order query goes through
 * `visibleOrders`, so a reviewer only reaches what the console's rules allow.
 */

type Reader = ReturnType<typeof getDb> | Tx;

/**
 * The order columns the console reads, with the name of the workspace it is for (shown for
 * an investor's inbound application). Price, refund, Stripe and payment fields are left out
 * on purpose: reviewers never see what the customer paid, so the verdict can't follow it.
 */
const ORDER_COLUMNS = {
  id: evaluationOrders.id,
  workspaceId: evaluationOrders.workspaceId,
  workspaceName: workspaces.name,
  source: evaluationOrders.source,
  applicationId: evaluationOrders.applicationId,
  tier: evaluationOrders.tier,
  state: evaluationOrders.state,
  companyName: evaluationOrders.companyName,
  stage: evaluationOrders.stage,
  rereviewOfOrderId: evaluationOrders.rereviewOfOrderId,
  materialCompleteAt: evaluationOrders.materialCompleteAt,
  promisedAt: evaluationOrders.promisedAt,
  pausedMs: evaluationOrders.pausedMs,
  clockPausedAt: evaluationOrders.clockPausedAt,
  releasedAt: evaluationOrders.releasedAt,
  withdrawnAt: evaluationOrders.withdrawnAt,
  createdAt: evaluationOrders.createdAt,
};

type OrderColumns = Pick<typeof evaluationOrders.$inferSelect, Exclude<keyof typeof ORDER_COLUMNS, "workspaceName">> & {
  workspaceName: string;
};

export type ReviewOrder = Omit<OrderColumns, "state" | "promisedAt" | "pausedMs" | "clockPausedAt" | "workspaceName"> & {
  state: ConsoleState;
  clock: DeliveryClock;
  /** Who the review is for: the founder who ordered it, or the investor whose inbound application it is. */
  customer: OrderCustomer;
};

/** Null for a state the console never opens; `visibleOrders` already filters those out. */
function toReviewOrder({ state, promisedAt, pausedMs, clockPausedAt, workspaceName, ...rest }: OrderColumns): ReviewOrder | null {
  return isConsoleState(state)
    ? { ...rest, state, clock: { promisedAt, pausedMs, clockPausedAt }, customer: orderCustomer(rest.source, workspaceName) }
    : null;
}

/** One Premium order the reviewer may open, or null. */
export async function getReviewOrder(staff: StaffContext, orderId: string): Promise<ReviewOrder | null> {
  const [row] = await getDb()
    .select(ORDER_COLUMNS)
    .from(evaluationOrders)
    .innerJoin(workspaces, eq(workspaces.id, evaluationOrders.workspaceId))
    .where(and(eq(evaluationOrders.id, orderId), visibleOrders(staff)))
    .limit(1);
  return row ? toReviewOrder(row) : null;
}

/** The same, locked for the rest of the transaction so gate changes on one order run one at a time. */
export async function lockReviewOrder(tx: Tx, staff: StaffContext, orderId: string): Promise<ReviewOrder | null> {
  const [row] = await tx
    .select(ORDER_COLUMNS)
    .from(evaluationOrders)
    .innerJoin(workspaces, eq(workspaces.id, evaluationOrders.workspaceId))
    .where(and(eq(evaluationOrders.id, orderId), visibleOrders(staff)))
    .for("update", { of: evaluationOrders })
    .limit(1);
  return row ? toReviewOrder(row) : null;
}

// ---------- gates ----------

export type GateRecord = GateState & {
  dueAt: Date | null;
  signedAt: Date | null;
  notes: string | null;
  checklist: Record<string, boolean>;
  evidenceFileIds: string[];
  recommendation: string | null;
  verdict: string | null;
  sentBackReason: string | null;
  assigneeName: string | null;
  signerName: string | null;
};

function blankGate(gate: GateId): GateRecord {
  return {
    gate,
    status: "pending",
    assigneeId: null,
    signedBy: null,
    dueAt: null,
    signedAt: null,
    notes: null,
    checklist: {},
    evidenceFileIds: [],
    recommendation: null,
    verdict: null,
    sentBackReason: null,
    assigneeName: null,
    signerName: null,
  };
}

const assignee = alias(user, "assignee");
const signer = alias(user, "signer");

/** An order's six gates in order, with who holds and who signed each. */
export async function loadGates(orderId: string, db: Reader = getDb()): Promise<GateRecord[]> {
  const rows = await db
    .select({
      gate: reviewGates.gate,
      status: reviewGates.status,
      assigneeId: reviewGates.assigneeId,
      signedBy: reviewGates.signedBy,
      dueAt: reviewGates.dueAt,
      signedAt: reviewGates.signedAt,
      notes: reviewGates.notes,
      checklist: reviewGates.checklist,
      evidenceFileIds: reviewGates.evidenceFileIds,
      recommendation: reviewGates.recommendation,
      verdict: reviewGates.verdict,
      sentBackReason: reviewGates.sentBackReason,
      assigneeName: assignee.name,
      signerName: signer.name,
    })
    .from(reviewGates)
    .leftJoin(assignee, eq(assignee.id, reviewGates.assigneeId))
    .leftJoin(signer, eq(signer.id, reviewGates.signedBy))
    .where(eq(reviewGates.orderId, orderId));
  return allGates(rows, blankGate);
}

/** Whether a reviewer question on the order is still waiting for the customer. */
export async function hasOpenQuestion(orderId: string, db: Reader = getDb()): Promise<boolean> {
  const [row] = await db
    .select({ id: orderMessages.id })
    .from(orderMessages)
    .where(and(eq(orderMessages.orderId, orderId), eq(orderMessages.isQuestion, true), isNull(orderMessages.answeredAt)))
    .limit(1);
  return row !== undefined;
}

// ---------- queue ----------

export type QueueGate = GateState & { dueAt: Date | null; assigneeName: string | null };

export type QueueOrder = Omit<QueueEntry, "gates"> &
  Pick<ReviewOrder, "id" | "companyName" | "stage" | "tier" | "rereviewOfOrderId" | "customer"> & { state: InReviewState; gates: QueueGate[] };

function blankQueueGate(gate: GateId): QueueGate {
  return { gate, status: "pending", assigneeId: null, signedBy: null, dueAt: null, assigneeName: null };
}

/** Premium orders with the review team (AI draft, in review, waiting on the customer). Unsorted. */
export async function listQueue(staff: StaffContext): Promise<QueueOrder[]> {
  const db = getDb();
  const orders = await db
    .select(ORDER_COLUMNS)
    .from(evaluationOrders)
    .innerJoin(workspaces, eq(workspaces.id, evaluationOrders.workspaceId))
    .where(visibleOrders(staff, IN_REVIEW_STATES));
  if (orders.length === 0) return [];
  const gateRows = await db
    .select({
      orderId: reviewGates.orderId,
      gate: reviewGates.gate,
      status: reviewGates.status,
      assigneeId: reviewGates.assigneeId,
      signedBy: reviewGates.signedBy,
      dueAt: reviewGates.dueAt,
      assigneeName: assignee.name,
    })
    .from(reviewGates)
    .leftJoin(assignee, eq(assignee.id, reviewGates.assigneeId))
    .where(
      inArray(
        reviewGates.orderId,
        orders.map((o) => o.id),
      ),
    );
  return orders.flatMap((row) => {
    const order = toReviewOrder(row);
    if (!order || !isInReview(order.state)) return [];
    return {
      id: order.id,
      companyName: order.companyName,
      stage: order.stage,
      tier: order.tier,
      state: order.state,
      rereviewOfOrderId: order.rereviewOfOrderId,
      customer: order.customer,
      clock: order.clock,
      createdAt: order.createdAt,
      gates: allGates(
        gateRows.filter((g) => g.orderId === order.id),
        blankQueueGate,
      ),
    };
  });
}

export type ReleasedOrder = Pick<ReviewOrder, "id" | "companyName" | "stage" | "rereviewOfOrderId" | "clock" | "customer"> & {
  releasedAt: Date;
  verdict: string | null;
  partnerName: string | null;
};

/** Premium reports released since `since`, newest first, with the G5 verdict and partner. */
export async function listReleased(staff: StaffContext, since: Date): Promise<ReleasedOrder[]> {
  const rows = await getDb()
    .select({ ...ORDER_COLUMNS, verdict: reviewGates.verdict, partnerName: signer.name })
    .from(evaluationOrders)
    .innerJoin(workspaces, eq(workspaces.id, evaluationOrders.workspaceId))
    .leftJoin(reviewGates, and(eq(reviewGates.orderId, evaluationOrders.id), eq(reviewGates.gate, "G5")))
    .leftJoin(signer, eq(signer.id, reviewGates.signedBy))
    .where(and(visibleOrders(staff, RELEASED_STATES), gte(evaluationOrders.releasedAt, since)))
    .orderBy(desc(evaluationOrders.releasedAt));
  return rows.flatMap(({ verdict, partnerName, ...row }) => {
    const order = toReviewOrder(row);
    if (!order?.releasedAt) return [];
    return [
      {
        id: order.id,
        companyName: order.companyName,
        stage: order.stage,
        rereviewOfOrderId: order.rereviewOfOrderId,
        customer: order.customer,
        clock: order.clock,
        releasedAt: order.releasedAt,
        verdict,
        partnerName,
      },
    ];
  });
}

// ---------- the order's thread, overrides and files ----------

export type ConsoleFile = { id: string; filename: string; sizeBytes: number };

/** Ready files of the order's own workspace, by id, in the order given. */
export async function orderFilesById(workspaceId: string, ids: readonly string[]): Promise<ConsoleFile[]> {
  if (ids.length === 0) return [];
  const rows = await getDb()
    .select({ id: files.id, filename: files.filename, sizeBytes: files.sizeBytes })
    .from(files)
    .where(and(inArray(files.id, [...ids]), eq(files.workspaceId, workspaceId), eq(files.status, "ready")));
  const byId = new Map(rows.map((f) => [f.id, f]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

export type ThreadMessage = {
  id: string;
  author: "founder" | "investor" | "reviewer" | "system";
  authorName: string | null;
  body: string;
  gate: GateId | null;
  isQuestion: boolean;
  answeredAt: Date | null;
  createdAt: Date;
  files: ConsoleFile[];
};

/** The order thread, oldest first: reviewer questions, the customer's answers and system notes. */
export async function orderThread(order: Pick<ReviewOrder, "id" | "workspaceId">): Promise<ThreadMessage[]> {
  const rows = await getDb()
    .select({
      id: orderMessages.id,
      author: orderMessages.author,
      authorName: user.name,
      body: orderMessages.body,
      gate: orderMessages.gate,
      isQuestion: orderMessages.isQuestion,
      answeredAt: orderMessages.answeredAt,
      createdAt: orderMessages.createdAt,
      fileIds: orderMessages.fileIds,
    })
    .from(orderMessages)
    .leftJoin(user, eq(user.id, orderMessages.authorId))
    .where(eq(orderMessages.orderId, order.id))
    .orderBy(asc(orderMessages.createdAt));
  const attached = await orderFilesById(order.workspaceId, [...new Set(rows.flatMap((r) => r.fileIds))]);
  const byId = new Map(attached.map((f) => [f.id, f]));
  return rows.map(({ fileIds, ...message }) => ({ ...message, files: fileIds.flatMap((id) => byId.get(id) ?? []) }));
}

export type OverrideEntry = {
  id: string;
  dimension: string;
  subScore: string;
  criterionName: string;
  fromScore: number;
  toScore: number;
  reason: string;
  gate: GateId;
  byName: string;
  createdAt: Date;
};

function isDimensionId(value: string): value is DimensionId {
  return (DIMENSION_IDS as readonly string[]).includes(value);
}

/** Every score change on the order, oldest first, with who made it. */
export async function orderOverrides(orderId: string): Promise<OverrideEntry[]> {
  const rows = await getDb()
    .select({
      id: scoreOverrides.id,
      dimension: scoreOverrides.dimension,
      subScore: scoreOverrides.subScore,
      fromScore: scoreOverrides.fromScore,
      toScore: scoreOverrides.toScore,
      reason: scoreOverrides.reason,
      gate: scoreOverrides.gate,
      byName: user.name,
      createdAt: scoreOverrides.createdAt,
    })
    .from(scoreOverrides)
    .innerJoin(user, eq(user.id, scoreOverrides.byUserId))
    .where(eq(scoreOverrides.orderId, orderId))
    .orderBy(asc(scoreOverrides.createdAt));
  return rows.map((r) => ({
    ...r,
    criterionName: (isDimensionId(r.dimension) ? criterion(r.dimension, r.subScore)?.name : undefined) ?? r.subScore,
  }));
}
