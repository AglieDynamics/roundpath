import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { investors, raiseInvestors, rounds } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import type { WorkspaceContext } from "@/lib/session";

export type MatchReason = { label: string; points: number };
export type PipelineCandidate = {
  investorId: string;
  matchScore: number | null;
  matchReasons: MatchReason[];
};

/** The workspace's current round: the most recent one that hasn't closed. */
export async function currentRound(workspaceId: string) {
  const [round] = await getDb()
    .select()
    .from(rounds)
    .where(and(eq(rounds.workspaceId, workspaceId), sql`${rounds.closedAt} is null`))
    .orderBy(asc(rounds.createdAt))
    .limit(1);
  return round ?? null;
}

/**
 * Adds directory investors to the founder's current round, in the Target column, keeping the
 * Match score and reasons they were added with. Investors already on the board are skipped.
 * Callers authorize the workspace with the raise_crm feature first.
 */
export async function addDirectoryInvestorsToPipeline(
  ctx: WorkspaceContext,
  candidates: PipelineCandidate[],
): Promise<{ added: number; skipped: number }> {
  if (ctx.workspace.kind !== "founder") throw new Error("Only founder workspaces have a raise pipeline");
  const round = await currentRound(ctx.workspace.id);
  if (!round) throw new Error("The workspace has no open round");

  const unique = [...new Map(candidates.map((c) => [c.investorId, c])).values()];
  if (unique.length === 0) return { added: 0, skipped: 0 };

  const db = getDb();
  const found = await db
    .select({ id: investors.id, name: investors.name, type: investors.type, location: investors.location, website: investors.website })
    .from(investors)
    .where(inArray(investors.id, unique.map((c) => c.investorId)));
  const byId = new Map(found.map((i) => [i.id, i]));

  const [{ maxPosition } = { maxPosition: 0 }] = await db
    .select({ maxPosition: sql<number>`coalesce(max(${raiseInvestors.position}), 0)::int` })
    .from(raiseInvestors)
    .where(and(eq(raiseInvestors.roundId, round.id), eq(raiseInvestors.stage, "target")));

  const rows = unique
    .filter((c) => byId.has(c.investorId))
    .map((c, i) => {
      const inv = byId.get(c.investorId)!;
      return {
        workspaceId: ctx.workspace.id,
        roundId: round.id,
        investorId: inv.id,
        name: inv.name,
        investorType: inv.type,
        location: inv.location,
        website: inv.website,
        stage: "target" as const,
        position: maxPosition + i + 1,
        matchScore: c.matchScore,
        matchReasons: c.matchReasons,
      };
    });
  if (rows.length === 0) return { added: 0, skipped: unique.length };

  const inserted = await db
    .insert(raiseInvestors)
    .values(rows)
    .onConflictDoNothing({ target: [raiseInvestors.roundId, raiseInvestors.investorId] })
    .returning({ id: raiseInvestors.id, investorId: raiseInvestors.investorId });

  await recordAudit({
    workspaceId: ctx.workspace.id,
    actorType: "user",
    actorId: ctx.user.id,
    action: "raise_investor.add",
    meta: { investorIds: inserted.map((r) => r.investorId), roundId: round.id },
  });
  return { added: inserted.length, skipped: unique.length - inserted.length };
}
