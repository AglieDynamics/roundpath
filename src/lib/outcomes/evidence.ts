import "server-only";
import { and, inArray, isNotNull, sql } from "drizzle-orm";
import { cacheLife, cacheTag } from "next/cache";
import { getDb } from "@/db";
import { outcomes } from "@/db/schema";
import { COMPANY_STAGES, type CompanyStage } from "@/lib/taxonomy";
import {
  ACTIVITY_WINDOW_DAYS,
  MIN_EVIDENCE_OUTCOMES,
  MIN_EVIDENCE_PARTIES,
  QUARTER_DAYS,
  RECENT_ACTIVITY_DAYS,
  baseReplyRate,
  meetsEvidenceThreshold,
  type IntentEvidence,
  type InvestorEvidence,
  type OutcomeEvidence,
} from "./model";
import { batches, countOfKind, partyCount, partyCountWhere, publishedOutcome } from "./record";

/** Tag on cached reads of outcome aggregates. */
export const OUTCOMES_CACHE_TAG = "outcomes";

const CONTACT_KINDS = ["reply", "no_reply"] as const;
const ACTIVITY_KINDS = ["meeting", "investment"] as const;

const total = sql<number>`count(*)::int`;
/** The evidence threshold on a group, so groups below it never leave the database. */
const passesThreshold = sql`count(*) >= ${MIN_EVIDENCE_OUTCOMES} and ${partyCount} >= ${MIN_EVIDENCE_PARTIES}`;

function withinDays(days: number) {
  return sql`${outcomes.createdAt} >= now() - make_interval(days => ${days})`;
}

const stageSet: ReadonlySet<string> = new Set(COMPANY_STAGES);

function isCompanyStage(value: string | null): value is CompanyStage {
  return value !== null && stageSet.has(value);
}

/** Published meetings and investments in the activity window, for these investors. */
function activityIn(investorIds: readonly string[]) {
  return and(publishedOutcome, inArray(outcomes.kind, [...ACTIVITY_KINDS]), withinDays(ACTIVITY_WINDOW_DAYS), inArray(outcomes.investorId, investorIds));
}

/**
 * Activity events by stage and by sector, each cell kept only when its own events pass the
 * threshold, so no cell narrows the evidence down to fewer parties than the total.
 */
async function activityFeatures(investorIds: readonly string[]): Promise<Map<string, Pick<IntentEvidence, "byStage" | "bySector">>> {
  const features = new Map<string, { byStage: Partial<Record<CompanyStage, number>>; bySector: Record<string, number> }>();
  const entry = (investorId: string) => {
    const found = features.get(investorId) ?? { byStage: {}, bySector: {} };
    features.set(investorId, found);
    return found;
  };
  const db = getDb();
  for (const batch of batches(investorIds)) {
    const [stages, sectors] = await Promise.all([
      db
        .select({ investorId: outcomes.investorId, stage: outcomes.stage, events: total })
        .from(outcomes)
        .where(and(activityIn(batch), isNotNull(outcomes.stage)))
        .groupBy(outcomes.investorId, outcomes.stage)
        .having(passesThreshold),
      db
        .select({ investorId: outcomes.investorId, sector: outcomes.sector, events: total })
        .from(outcomes)
        .where(and(activityIn(batch), isNotNull(outcomes.sector)))
        .groupBy(outcomes.investorId, outcomes.sector)
        .having(passesThreshold),
    ]);
    for (const row of stages) if (isCompanyStage(row.stage)) entry(row.investorId).byStage[row.stage] = row.events;
    for (const row of sectors) if (row.sector) entry(row.investorId).bySector[row.sector] = row.events;
  }
  return features;
}

/**
 * Published evidence for Match layers 4 and 5: per investor, aggregates over the published
 * outcomes that pass the evidence threshold, and nothing for the rest. Outcomes are published
 * only by the scheduled rollup, so this changes when it runs; the read is cached for minutes.
 */
export async function getOutcomeEvidence(): Promise<OutcomeEvidence> {
  "use cache";
  cacheLife("minutes");
  cacheTag(OUTCOMES_CACHE_TAG);

  const db = getDb();
  const inQuarter = withinDays(QUARTER_DAYS);
  const [[base], response, intent] = await Promise.all([
    db
      .select({ replies: countOfKind("reply"), contacts: total })
      .from(outcomes)
      .where(and(publishedOutcome, inArray(outcomes.kind, [...CONTACT_KINDS]))),
    db
      .select({ investorId: outcomes.investorId, contacts: total, replies: countOfKind("reply"), parties: partyCount })
      .from(outcomes)
      .where(and(publishedOutcome, inArray(outcomes.kind, [...CONTACT_KINDS])))
      .groupBy(outcomes.investorId)
      .having(passesThreshold),
    db
      .select({
        investorId: outcomes.investorId,
        events: total,
        parties: partyCount,
        recentEvents: sql<number>`(count(*) filter (where ${withinDays(RECENT_ACTIVITY_DAYS)}))::int`,
        quarterEvents: sql<number>`(count(*) filter (where ${inQuarter}))::int`,
        quarterParties: partyCountWhere(inQuarter),
      })
      .from(outcomes)
      .where(and(publishedOutcome, inArray(outcomes.kind, [...ACTIVITY_KINDS]), withinDays(ACTIVITY_WINDOW_DAYS)))
      .groupBy(outcomes.investorId)
      .having(passesThreshold),
  ]);
  const features = await activityFeatures(intent.map((i) => i.investorId));

  const investors: Record<string, InvestorEvidence> = {};
  const entry = (id: string): InvestorEvidence => (investors[id] ??= { response: null, intent: null });
  for (const r of response) entry(r.investorId).response = { contacts: r.contacts, replies: r.replies, parties: r.parties };
  for (const i of intent) {
    entry(i.investorId).intent = {
      events: i.events,
      parties: i.parties,
      recentEvents: i.recentEvents,
      activeThisQuarter: meetsEvidenceThreshold({ outcomes: i.quarterEvents, parties: i.quarterParties }),
      byStage: features.get(i.investorId)?.byStage ?? {},
      bySector: features.get(i.investorId)?.bySector ?? {},
    };
  }
  return { baseReplyRate: baseReplyRate(base?.replies ?? 0, base?.contacts ?? 0), investors };
}
