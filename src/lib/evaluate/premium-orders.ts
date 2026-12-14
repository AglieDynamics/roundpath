import "server-only";
import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import { getDb, type Tx } from "@/db";
import { evaluationOrders, files, orderMessages, reviewGates, scoreOverrides, user, workspaceMembers, workspaces } from "@/db/schema";
import { sha256Hex } from "@/lib/crypto";
import { env } from "@/lib/env";
import { absoluteUrl } from "@/lib/http";
import { enqueueJob } from "@/lib/jobs/queue";
import { gateName, gateRole } from "@/lib/review/rules";
import { STAFF_ROLE_LABEL, type GateId } from "@/lib/taxonomy";
import { latestEvaluation, type OrderRow } from "./orders";
import { releasedReview, type GateRow, type ReleasedReview } from "./premium";
import { canonicalReport, type ReportContent } from "./report-hash";

/**
 * Premium reads for the founder's order page and the shared report: the review gates, the
 * order thread, the signed review record and the report content its hash covers. Callers
 * scope the order to their workspace first; queries here start from that order.
 */

export async function gateRows(orderId: string, tx?: Tx): Promise<GateRow[]> {
  return (tx ?? getDb())
    .select({
      gate: reviewGates.gate,
      status: reviewGates.status,
      assigneeId: reviewGates.assigneeId,
      signedBy: reviewGates.signedBy,
      dueAt: reviewGates.dueAt,
      signedAt: reviewGates.signedAt,
    })
    .from(reviewGates)
    .where(eq(reviewGates.orderId, orderId));
}

export function isG1Signed(gates: readonly GateRow[]): boolean {
  return gates.some((g) => g.gate === "G1" && g.status === "signed");
}

/** The signed review record of a released order: signers by name, the partner's recommendation. */
export async function loadReleasedReview(order: Pick<OrderRow, "id" | "releasedAt">): Promise<ReleasedReview | null> {
  if (!order.releasedAt) return null;
  const rows = await getDb()
    .select({
      gate: reviewGates.gate,
      signedAt: reviewGates.signedAt,
      signerName: user.name,
      recommendation: reviewGates.recommendation,
      verdict: reviewGates.verdict,
    })
    .from(reviewGates)
    .leftJoin(user, eq(user.id, reviewGates.signedBy))
    .where(and(eq(reviewGates.orderId, order.id), eq(reviewGates.status, "signed")));
  return releasedReview(rows, order.releasedAt);
}

// ---------- the order thread ----------

export type ThreadFile = { id: string; name: string };

export type ThreadMessage = {
  id: string;
  author: "founder" | "reviewer" | "system";
  /** Founders by name; reviewers by the role holding the gate, never by name. */
  authorLabel: string;
  body: string;
  files: ThreadFile[];
  isQuestion: boolean;
  answeredAt: Date | null;
  gate: GateId | null;
  createdAt: Date;
};

function reviewerLabel(gate: GateId | null): string {
  return gate ? `${STAFF_ROLE_LABEL[gateRole(gate)]}, ${gate} ${gateName(gate)}` : "RoundPath reviewer";
}

/**
 * The order's messages, oldest first. Attached files are listed only when they belong to the
 * order's workspace (reviewer evidence lives elsewhere and isn't the founder's to open).
 */
export async function loadThread(orderId: string, workspaceId: string): Promise<ThreadMessage[]> {
  const db = getDb();
  const rows = await db
    .select({ message: orderMessages, authorName: user.name })
    .from(orderMessages)
    .leftJoin(user, eq(user.id, orderMessages.authorId))
    .where(eq(orderMessages.orderId, orderId))
    .orderBy(asc(orderMessages.createdAt));
  const fileIds = [...new Set(rows.flatMap((r) => r.message.fileIds))];
  const fileRows =
    fileIds.length === 0
      ? []
      : await db
          .select({ id: files.id, name: files.filename })
          .from(files)
          .where(and(inArray(files.id, fileIds), eq(files.workspaceId, workspaceId), eq(files.status, "ready")));
  const names = new Map(fileRows.map((f) => [f.id, f.name]));
  return rows.map(({ message: m, authorName }) => ({
    id: m.id,
    author: m.author,
    authorLabel: m.author === "founder" ? (authorName ?? "Your team") : m.author === "reviewer" ? reviewerLabel(m.gate) : "RoundPath",
    body: m.body,
    files: m.fileIds.flatMap((id) => {
      const name = names.get(id);
      return name ? [{ id, name }] : [];
    }),
    isQuestion: m.isQuestion,
    answeredAt: m.answeredAt,
    gate: m.gate,
    createdAt: m.createdAt,
  }));
}

/** Questions reviewers asked on the order and how many still wait for the founder. */
export function questionCounts(thread: readonly ThreadMessage[]): { asked: number; open: number } {
  const questions = thread.filter((m) => m.isQuestion);
  return { asked: questions.length, open: questions.filter((m) => m.answeredAt === null).length };
}

// ---------- re-reviews ----------

/** The free re-review already requested for an order, if any. */
export async function rereviewFor(orderId: string, workspaceId: string, tx?: Tx): Promise<{ id: string } | null> {
  const [row] = await (tx ?? getDb())
    .select({ id: evaluationOrders.id })
    .from(evaluationOrders)
    .where(and(eq(evaluationOrders.rereviewOfOrderId, orderId), eq(evaluationOrders.workspaceId, workspaceId)))
    .orderBy(desc(evaluationOrders.createdAt))
    .limit(1);
  return row ?? null;
}

// ---------- notifications ----------

/**
 * Emails the workspace's owners and the member who ordered (while still a member), each once
 * per dedupe key, with a link to the order. Pass the transaction that records what the email
 * reports, so it is queued only if that commits.
 */
export async function emailOrderTeam(
  order: Pick<OrderRow, "id" | "workspaceId" | "orderedBy">,
  message: { subject: string; lines: string[]; dedupeKey: string },
  tx?: Tx,
): Promise<void> {
  const db = tx ?? getDb();
  const [workspace] = await db.select({ slug: workspaces.slug }).from(workspaces).where(eq(workspaces.id, order.workspaceId)).limit(1);
  if (!workspace) return;
  const isOrderer = order.orderedBy ? eq(workspaceMembers.userId, order.orderedBy) : undefined;
  const recipients = await db
    .selectDistinct({ id: user.id, email: user.email })
    .from(workspaceMembers)
    .innerJoin(user, eq(user.id, workspaceMembers.userId))
    .where(and(eq(workspaceMembers.workspaceId, order.workspaceId), or(eq(workspaceMembers.role, "owner"), isOrderer)));
  const link = absoluteUrl(`/w/${workspace.slug}/raise/evaluations/${order.id}`, env.APP_URL);
  const text = [...message.lines, "", link].join("\n");
  for (const recipient of recipients) {
    await enqueueJob(
      "email.send",
      { to: recipient.email, subject: message.subject, text },
      { dedupeKey: `${message.dedupeKey}:${recipient.id}`, tx },
    );
  }
}

// ---------- the report a hash covers ----------

/**
 * Everything a released Premium report shows, as stored now. Null when the order isn't
 * released or has no evaluation.
 */
export async function loadReportContent(order: Pick<OrderRow, "id" | "releasedAt">): Promise<ReportContent | null> {
  if (!order.releasedAt) return null;
  const db = getDb();
  const [evaluation, overrides, gates] = await Promise.all([
    latestEvaluation(order.id),
    db
      .select({
        id: scoreOverrides.id,
        dimension: scoreOverrides.dimension,
        subScore: scoreOverrides.subScore,
        fromScore: scoreOverrides.fromScore,
        toScore: scoreOverrides.toScore,
        reason: scoreOverrides.reason,
        gate: scoreOverrides.gate,
        byUserId: scoreOverrides.byUserId,
        createdAt: scoreOverrides.createdAt,
      })
      .from(scoreOverrides)
      .where(eq(scoreOverrides.orderId, order.id)),
    db
      .select({
        gate: reviewGates.gate,
        signedBy: reviewGates.signedBy,
        signedAt: reviewGates.signedAt,
        recommendation: reviewGates.recommendation,
        verdict: reviewGates.verdict,
      })
      .from(reviewGates)
      .where(and(eq(reviewGates.orderId, order.id), eq(reviewGates.status, "signed"))),
  ]);
  if (!evaluation) return null;
  return {
    orderId: order.id,
    releasedAt: order.releasedAt,
    evaluation: {
      id: evaluation.id,
      version: evaluation.version,
      scorecard: evaluation.scorecard,
      claims: evaluation.claims,
      redFlags: evaluation.redFlags,
      questions: evaluation.questions,
      valuation: evaluation.valuation,
    },
    overrides,
    gates,
  };
}

/** SHA-256 (hex) of the report's canonical JSON. */
export function reportHash(content: ReportContent): string {
  return sha256Hex(canonicalReport(content));
}
