import "server-only";
import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { investors, matchProfiles, shortlistItems } from "@/db/schema";
import type { WorkspaceContext } from "@/lib/session";
import type { CompanyStage } from "@/lib/taxonomy";
import { currentRound } from "./add-investors";

export type WallPreviewData = {
  round: { name: string; currency: string; targetAmount: number | null } | null;
  profile: { stage: CompanyStage; sectors: string[]; roundSizeUsd: number | null } | null;
  shortlist: { investorId: string; name: string; type: string; location: string | null }[];
  shortlistTotal: number;
};

const PREVIEW_CARDS = 6;

/** The person's own shortlist and Match round, to preview the board behind the paywall. */
export async function loadWallPreview(ctx: WorkspaceContext): Promise<WallPreviewData> {
  const db = getDb();
  const [round, [profile], shortlist] = await Promise.all([
    currentRound(ctx.workspace.id),
    db
      .select({ stage: matchProfiles.stage, sectors: matchProfiles.sectors, roundSizeUsd: matchProfiles.roundSizeUsd })
      .from(matchProfiles)
      .where(eq(matchProfiles.userId, ctx.user.id))
      .limit(1),
    db
      .select({ investorId: investors.id, name: investors.name, type: investors.type, location: investors.location })
      .from(shortlistItems)
      .innerJoin(investors, eq(investors.id, shortlistItems.investorId))
      .where(eq(shortlistItems.userId, ctx.user.id))
      .orderBy(desc(shortlistItems.createdAt)),
  ]);
  return {
    round: round ? { name: round.name, currency: round.currency, targetAmount: round.targetAmount } : null,
    profile: profile ?? null,
    shortlist: shortlist.slice(0, PREVIEW_CARDS),
    shortlistTotal: shortlist.length,
  };
}
