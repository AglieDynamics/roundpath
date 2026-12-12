import "server-only";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { getDb, type Tx } from "@/db";
import { companies, investorStats, outcomes, raiseInvestors, raiseStageEvents } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { sha256Hex } from "@/lib/crypto";
import type { WorkspaceContext } from "@/lib/session";
import type { CompanyStage, RaiseStage } from "@/lib/taxonomy";
import { outcomeDedupeKey, planStageChange, type LearningOutcome, type StageChangePlan } from "./stage-rules";

/** Coarse features of the founder's company recorded with each outcome. Never its name. */
type CompanyFeatures = { stage: CompanyStage | null; sector: string | null; country: string | null };

const STAT_FOR: Record<LearningOutcome, "replies" | "meetings" | "passes" | "investments"> = {
  reply: "replies",
  meeting: "meetings",
  pass: "passes",
  investment: "investments",
};

async function companyFeatures(tx: Tx, workspaceId: string): Promise<CompanyFeatures> {
  const [company] = await tx
    .select({ stage: companies.stage, sectors: companies.sectors, country: companies.country })
    .from(companies)
    .where(eq(companies.workspaceId, workspaceId))
    .limit(1);
  return { stage: company?.stage ?? null, sector: company?.sectors[0] ?? null, country: company?.country ?? null };
}

/**
 * Records outcomes for a directory investor (once per card and kind, via the dedupe hash)
 * and adds what was actually new to the investor's reply counters.
 */
async function recordLearning(
  tx: Tx,
  card: { id: string; investorId: string; matchScore: number | null },
  plan: StageChangePlan,
  workspaceId: string,
  now: Date,
): Promise<void> {
  const company = plan.outcomes.length > 0 ? await companyFeatures(tx, workspaceId) : null;
  const inserted =
    company === null
      ? []
      : await tx
          .insert(outcomes)
          .values(
            plan.outcomes.map((kind) => ({
              investorId: card.investorId,
              kind,
              source: "raise" as const,
              stage: company.stage,
              sector: company.sector,
              country: company.country,
              matchScore: card.matchScore,
              dedupeHash: sha256Hex(outcomeDedupeKey(card.id, kind)),
            })),
          )
          .onConflictDoNothing({ target: outcomes.dedupeHash })
          .returning({ kind: outcomes.kind });

  const recorded = new Set<string>(inserted.map((r) => r.kind));
  const delta = { intros: plan.countIntro ? 1 : 0, replies: 0, meetings: 0, passes: 0, investments: 0 };
  for (const kind of plan.outcomes) if (recorded.has(kind)) delta[STAT_FOR[kind]] += 1;
  if (Object.values(delta).every((n) => n === 0)) return;

  await tx
    .insert(investorStats)
    .values({ investorId: card.investorId, ...delta, updatedAt: now })
    .onConflictDoUpdate({
      target: investorStats.investorId,
      set: {
        intros: sql`${investorStats.intros} + excluded.intros`,
        replies: sql`${investorStats.replies} + excluded.replies`,
        meetings: sql`${investorStats.meetings} + excluded.meetings`,
        passes: sql`${investorStats.passes} + excluded.passes`,
        investments: sql`${investorStats.investments} + excluded.investments`,
        updatedAt: now,
      },
    });
}

/**
 * Moves a board card to a stage and a place in that column (`index` among the other cards;
 * null appends). A real stage change also sets the contact and reply timestamps, appends to
 * the stage history, records learning outcomes for directory investors and is audited.
 * Returns false when the card is not on this workspace's board.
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
        matchScore: raiseInvestors.matchScore,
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
      if (card.investorId) {
        await recordLearning(tx, { id: card.id, investorId: card.investorId, matchScore: card.matchScore }, plan, workspaceId, now);
      }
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
