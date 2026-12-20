import "server-only";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { raiseInvestors, raiseStageEvents } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { holdRaiseCardOutcomes } from "@/lib/outcomes/rollup";
import type { WorkspaceContext } from "@/lib/session";
import type { RaiseStage } from "@/lib/taxonomy";
import { planStageChange } from "./stage-rules";

/**
 * Moves a board card to a stage and a place in that column (`index` among the other cards;
 * null appends). A real stage change also sets the contact and reply timestamps, appends to
 * the stage history, records the card's outcomes for directory investors, held back until the
 * scheduled rollup publishes them (see lib/outcomes), and is audited. Returns false when the
 * card is not on this workspace's board.
 */
export async function moveRaiseInvestor(
  ctx: WorkspaceContext,
  input: { id: string; to: RaiseStage; index: number | null },
): Promise<boolean> {
  const workspaceId = ctx.workspace.id;
  return getDb().transaction(async (tx) => {
    const [card] = await tx
      .select({
        id: raiseInvestors.id,
        roundId: raiseInvestors.roundId,
        investorId: raiseInvestors.investorId,
        stage: raiseInvestors.stage,
        firstContactAt: raiseInvestors.firstContactAt,
        firstReplyAt: raiseInvestors.firstReplyAt,
      })
      .from(raiseInvestors)
      .where(and(eq(raiseInvestors.id, input.id), eq(raiseInvestors.workspaceId, workspaceId)))
      .for("update")
      .limit(1);
    if (!card) return false;

    const plan = planStageChange(card, input.to);
    if (plan) {
      const now = new Date();
      await tx
        .update(raiseInvestors)
        .set({
          stage: input.to,
          stageChangedAt: now,
          ...(plan.setFirstContactAt ? { firstContactAt: now } : {}),
          ...(plan.setFirstReplyAt ? { firstReplyAt: now } : {}),
        })
        .where(eq(raiseInvestors.id, card.id));
      await tx.insert(raiseStageEvents).values({ raiseInvestorId: card.id, fromStage: card.stage, toStage: input.to, at: now });
      if (card.investorId) await holdRaiseCardOutcomes(tx, card.id, now);
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "raise_investor.stage_change",
          targetType: "raise_investor",
          targetId: card.id,
          meta: { from: card.stage, to: input.to },
        },
        tx,
      );
    }

    const others = await tx
      .select({ id: raiseInvestors.id })
      .from(raiseInvestors)
      .where(and(eq(raiseInvestors.roundId, card.roundId), eq(raiseInvestors.stage, input.to), ne(raiseInvestors.id, card.id)))
      .orderBy(asc(raiseInvestors.position), asc(raiseInvestors.createdAt));
    const ordered = others.map((o) => o.id);
    const at = input.index === null ? ordered.length : Math.min(Math.max(input.index, 0), ordered.length);
    ordered.splice(at, 0, card.id);

    await tx
      .update(raiseInvestors)
      .set({
        position: sql`case ${sql.join(
          ordered.map((id, i) => sql`when ${raiseInvestors.id} = ${id} then ${i + 1}::int`),
          sql` `,
        )} else ${raiseInvestors.position} end`,
      })
      .where(and(eq(raiseInvestors.workspaceId, workspaceId), inArray(raiseInvestors.id, ordered)));
    return true;
  });
}
