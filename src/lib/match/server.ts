import "server-only";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { matchProfiles } from "@/db/schema";
import { getDirectoryData } from "@/lib/directory/investors";
import type { DirectoryData } from "@/lib/directory/types";
import type { PipelineCandidate } from "@/lib/raise/add-investors";
import { fromMatchProfile, toMatchProfile } from "./params";
import { pipelineReasons, scoreInvestor, type MatchInput, type ScoringContext } from "./score";

/** Scoring context: the directory's country-to-region map and the year it was loaded in. */
export function matchContext(data: DirectoryData): ScoringContext {
  return { countryRegion: data.countryRegion, currentYear: data.asOfYear };
}

/** The last Match input the person ran, or null when they have none saved. */
export async function getMatchProfile(userId: string): Promise<MatchInput | null> {
  const [row] = await getDb().select().from(matchProfiles).where(eq(matchProfiles.userId, userId)).limit(1);
  return row ? fromMatchProfile(row) : null;
}

export async function saveMatchProfile(userId: string, input: MatchInput): Promise<void> {
  const values = toMatchProfile(input);
  await getDb()
    .insert(matchProfiles)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: matchProfiles.userId, set: { ...values, updatedAt: new Date() } });
}

/**
 * Pipeline candidates for directory investors, scored against `input` when there is one.
 * Ids the directory doesn't list are dropped.
 */
export async function pipelineCandidates(investorIds: readonly string[], input: MatchInput | null): Promise<PipelineCandidate[]> {
  const data = await getDirectoryData();
  const wanted = new Set(investorIds);
  const context = matchContext(data);
  return data.investors
    .filter((inv) => wanted.has(inv.id))
    .map((inv) => {
      if (!input) return { investorId: inv.id, matchScore: null, matchReasons: [] };
      const scored = scoreInvestor(input, inv, context);
      return { investorId: inv.id, matchScore: scored.score, matchReasons: pipelineReasons(scored.parts) };
    });
}
