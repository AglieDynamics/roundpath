import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb, type Tx } from "@/db";
import { evaluationOrders, qualitySamples, reviewGates, user } from "@/db/schema";
import type { Grade } from "@/lib/evaluate/engine";
import { evaluationViewFor } from "@/lib/evaluate/orders";
import { visibleOrders, type StaffContext } from "./access";
import { allGates, RELEASED_STATES } from "./console";
import type { GateState } from "./rules";

/** Quality sampling: one in ten released Premium reports gets a second partner's read. */

export type QualitySample = {
  orderId: string;
  companyName: string;
  releasedAt: Date | null;
  /** The grade the report was released with, overrides applied; null when the draft can't be read. */
  releasedGrade: Grade | null;
  secondPartnerId: string | null;
  secondPartnerName: string | null;
  gradeDifference: number | null;
  /** The second partner's own grade, once their read is recorded. */
  secondGrade: string | null;
  notes: string | null;
  sampledAt: Date;
  completedAt: Date | null;
  discussedAt: Date | null;
  /** The order's gates, for the second-reader rule (who signed G5 and G6). */
  gates: GateState[];
};

const blank = (gate: GateState["gate"]): GateState => ({ gate, status: "pending", assigneeId: null, signedBy: null });

/** Sampled reports the reviewer may open, newest sample first. */
export async function listSamples(staff: StaffContext): Promise<QualitySample[]> {
  const db = getDb();
  const rows = await db
    .select({
      orderId: qualitySamples.orderId,
      companyName: evaluationOrders.companyName,
      releasedAt: evaluationOrders.releasedAt,
      secondPartnerId: qualitySamples.secondPartnerId,
      secondPartnerName: user.name,
      gradeDifference: qualitySamples.gradeDifference,
      secondGrade: qualitySamples.secondGrade,
      notes: qualitySamples.notes,
      sampledAt: qualitySamples.createdAt,
      completedAt: qualitySamples.completedAt,
      discussedAt: qualitySamples.discussedAt,
    })
    .from(qualitySamples)
    .innerJoin(evaluationOrders, eq(evaluationOrders.id, qualitySamples.orderId))
    .leftJoin(user, eq(user.id, qualitySamples.secondPartnerId))
    .where(visibleOrders(staff, RELEASED_STATES))
    .orderBy(desc(qualitySamples.createdAt));
  if (rows.length === 0) return [];

  const orderIds = rows.map((r) => r.orderId);
  const [gateRows, grades] = await Promise.all([
    db
      .select({ orderId: reviewGates.orderId, gate: reviewGates.gate, status: reviewGates.status, assigneeId: reviewGates.assigneeId, signedBy: reviewGates.signedBy })
      .from(reviewGates)
      .where(inArray(reviewGates.orderId, orderIds)),
    Promise.all(orderIds.map(async (id) => (await evaluationViewFor(id))?.grade ?? null)),
  ]);
  return rows.map((row, i) => ({
    ...row,
    releasedGrade: grades[i] ?? null,
    gates: allGates(
      gateRows.filter((g) => g.orderId === row.orderId),
      blank,
    ),
  }));
}

/** One sample on a released order the reviewer may open, locked for the rest of the transaction. */
export async function lockSample(tx: Tx, staff: StaffContext, orderId: string) {
  const [row] = await tx
    .select({
      orderId: qualitySamples.orderId,
      workspaceId: evaluationOrders.workspaceId,
      secondPartnerId: qualitySamples.secondPartnerId,
      completedAt: qualitySamples.completedAt,
      gradeDifference: qualitySamples.gradeDifference,
      discussedAt: qualitySamples.discussedAt,
    })
    .from(qualitySamples)
    .innerJoin(evaluationOrders, eq(evaluationOrders.id, qualitySamples.orderId))
    .where(and(eq(qualitySamples.orderId, orderId), visibleOrders(staff, RELEASED_STATES)))
    .for("update", { of: qualitySamples })
    .limit(1);
  return row ?? null;
}
