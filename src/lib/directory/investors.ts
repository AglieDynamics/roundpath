import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { cacheLife, cacheTag } from "next/cache";
import { getDb } from "@/db";
import { investorStats, investors } from "@/db/schema";
import { buildFacets, countryRegionMap, type DirectoryData, type DirectoryInvestor } from "./types";

/** Tag on every cached read of the investors table; revalidate it after the directory is reloaded. */
export const INVESTORS_CACHE_TAG = "investors";

/** Source flag in `extra.a`: 1 investing now, 0 not taking deals. */
const investingFlag = sql<number | null>`(${investors.extra}->>'a')::int`;

function toInvestingNow(flag: number | null): boolean | null {
  if (flag === 1) return true;
  if (flag === 0) return false;
  return null;
}

/** Investors that may be listed: not opted out and not confirmed inactive. */
const listable = and(eq(investors.optedOut, false), eq(investors.inactive, false));

/**
 * Every listable investor with the fields lists and Match need, plus the facets for filters.
 * About 18,500 rows: Match scores them all in memory, the way the original site did.
 */
export async function getDirectoryData(): Promise<DirectoryData> {
  "use cache";
  cacheLife("hours");
  cacheTag(INVESTORS_CACHE_TAG);

  const rows = await getDb()
    .select({
      id: investors.id,
      name: investors.name,
      type: investors.type,
      country: investors.country,
      region: investors.region,
      location: investors.location,
      website: investors.website,
      faviconUrl: investors.faviconUrl,
      linkedinUrl: investors.linkedinUrl,
      description: investors.description,
      stageCodes: investors.stageCodes,
      sectors: investors.sectors,
      sectorFocusText: investors.sectorFocusText,
      generalist: investors.generalist,
      investmentGeography: investors.investmentGeography,
      chequeText: investors.chequeText,
      chequeMinUsd: investors.chequeMinUsd,
      chequeMaxUsd: investors.chequeMaxUsd,
      fundSizeText: investors.fundSizeText,
      fundSizeUsdM: investors.fundSizeUsdM,
      fundYear: investors.fundYear,
      investmentCount: investors.investmentCount,
      sourceListCount: investors.sourceListCount,
      investingFlag,
    })
    .from(investors)
    .where(listable)
    .orderBy(asc(investors.id));

  const list: DirectoryInvestor[] = rows.map(({ investingFlag: flag, ...row }) => ({
    ...row,
    investingNow: toInvestingNow(flag),
  }));
  // Read inside the cached scope, so rendering never touches the clock.
  return { investors: list, countryRegion: countryRegionMap(list), facets: buildFacets(list), asOfYear: new Date().getFullYear() };
}

export type InvestorProfile = DirectoryInvestor & {
  canLead: boolean | null;
  inactive: boolean;
  /** The name was cut off in its source PDF. */
  nameTruncated: boolean;
  /** The profile was checked against the firm's own site. */
  profileChecked: boolean;
  updatedAt: Date;
  /** Reply behaviour recorded on RoundPath, counts only. Null until there is any. */
  activity: { intros: number; replies: number; meetings: number; passes: number; investments: number } | null;
};

/** One investor with every field the directory holds, or null when missing or opted out. */
export async function getInvestorProfile(id: string): Promise<InvestorProfile | null> {
  "use cache";
  cacheLife("hours");
  cacheTag(INVESTORS_CACHE_TAG);

  const [row] = await getDb()
    .select({
      investor: investors,
      investingFlag,
      nameTruncated: sql<boolean>`coalesce(${investors.extra}->>'tr' = '1', false)`,
      profileChecked: sql<boolean>`coalesce(${investors.extra}->>'rs' = '1', false)`,
      stats: investorStats,
    })
    .from(investors)
    .leftJoin(investorStats, eq(investorStats.investorId, investors.id))
    .where(and(eq(investors.id, id), eq(investors.optedOut, false)))
    .limit(1);
  if (!row) return null;

  const inv = row.investor;
  const stats = row.stats;
  return {
    id: inv.id,
    name: inv.name,
    type: inv.type,
    country: inv.country,
    region: inv.region,
    location: inv.location,
    website: inv.website,
    faviconUrl: inv.faviconUrl,
    linkedinUrl: inv.linkedinUrl,
    description: inv.description,
    stageCodes: inv.stageCodes,
    sectors: inv.sectors,
    sectorFocusText: inv.sectorFocusText,
    generalist: inv.generalist,
    investmentGeography: inv.investmentGeography,
    chequeText: inv.chequeText,
    chequeMinUsd: inv.chequeMinUsd,
    chequeMaxUsd: inv.chequeMaxUsd,
    fundSizeText: inv.fundSizeText,
    fundSizeUsdM: inv.fundSizeUsdM,
    fundYear: inv.fundYear,
    investmentCount: inv.investmentCount,
    sourceListCount: inv.sourceListCount,
    investingNow: toInvestingNow(row.investingFlag),
    canLead: inv.canLead,
    inactive: inv.inactive,
    nameTruncated: row.nameTruncated,
    profileChecked: row.profileChecked,
    updatedAt: inv.updatedAt,
    activity:
      stats && stats.intros + stats.replies + stats.meetings + stats.passes + stats.investments > 0
        ? {
            intros: stats.intros,
            replies: stats.replies,
            meetings: stats.meetings,
            passes: stats.passes,
            investments: stats.investments,
          }
        : null,
  };
}
