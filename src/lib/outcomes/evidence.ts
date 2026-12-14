import "server-only";
import { and, inArray, sql } from "drizzle-orm";
import { cacheLife, cacheTag } from "next/cache";
import { getDb } from "@/db";
import { outcomes } from "@/db/schema";
import { COMPANY_STAGES, type CompanyStage } from "@/lib/taxonomy";
import {
  ACTIVITY_WINDOW_DAYS,
  MIN_EVIDENCE_OUTCOMES,
  MIN_EVIDENCE_WORKSPACES,
  QUARTER_DAYS,
  RECENT_ACTIVITY_DAYS,
  baseReplyRate,
  meetsEvidenceThreshold,
  type IntentEvidence,
  type InvestorEvidence,
  type OutcomeEvidence,
} from "./model";
import { batches, countOfKind, outcomeContributor } from "./record";

/** Tag on cached reads of outcome aggregates. */
export const OUTCOMES_CACHE_TAG = "outcomes";

const CONTACT_KINDS = ["reply", "no_reply"] as const;
const ACTIVITY_KINDS = ["meeting", "investment"] as const;

const total = sql<number>`count(*)::int`;
const contributors = sql<number>`count(distinct ${outcomeContributor})::int`;
/** The evidence threshold on a group, so investors below it never leave the database. */
const passesThreshold = sql`count(*) >= ${MIN_EVIDENCE_OUTCOMES} and count(distinct ${outcomeContributor}) >= ${MIN_EVIDENCE_WORKSPACES}`;

function withinDays(days: number) {
  return sql`${outcomes.createdAt} >= now() - make_interval(days => ${days})`;
}

const stageSet: ReadonlySet<string> = new Set(COMPANY_STAGES);

function isCompanyStage(value: string | null): value is CompanyStage {
  return value !== null && stageSet.has(value);
}

/** Activity events by stage and by sector for investors whose activity passed the threshold. */
async function activityFeatures(investorIds: readonly string[]): Promise<Map<string, Pick<IntentEvidence, "byStage" | "bySector">>> {
  const features = new Map<string, { byStage: Partial<Record<CompanyStage, number>>; bySector: Record<string, number> }>();
  for (const batch of batches(investorIds)) {
    const rows = await getDb()
      .select({ investorId: outcomes.investorId, stage: outcomes.stage, sector: outcomes.sector, events: total })
      .from(outcomes)
      .where(and(inArray(outcomes.kind, [...ACTIVITY_KINDS]), withinDays(ACTIVITY_WINDOW_DAYS), inArray(outcomes.investorId, batch)))
      .groupBy(outcomes.investorId, outcomes.stage, outcomes.sector);
    for (const row of rows) {
      const entry = features.get(row.investorId) ?? { byStage: {}, bySector: {} };
      if (isCompanyStage(row.stage)) entry.byStage[row.stage] = (entry.byStage[row.stage] ?? 0) + row.events;
      if (row.sector) entry.bySector[row.sector] = (entry.bySector[row.sector] ?? 0) + row.events;
      features.set(row.investorId, entry);
    }
  }
  return features;
}

/**
 * Published evidence for Match layers 4 and 5: per investor, aggregates over the outcomes
 * that pass the evidence threshold, and nothing for the rest. Cached for a minute or so;
 * the rollup's changes show on the next refresh.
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
      .where(inArray(outcomes.kind, [...CONTACT_KINDS])),
    db
      .select({ investorId: outcomes.investorId, contacts: total, replies: countOfKind("reply"), workspaces: contributors })
      .from(outcomes)
      .where(inArray(outcomes.kind, [...CONTACT_KINDS]))
      .groupBy(outcomes.investorId)
      .having(passesThreshold),
    db
      .select({
        investorId: outcomes.investorId,
        events: total,
        workspaces: contributors,
        recentEvents: sql<number>`(count(*) filter (where ${withinDays(RECENT_ACTIVITY_DAYS)}))::int`,
        quarterEvents: sql<number>`(count(*) filter (where ${inQuarter}))::int`,
        quarterWorkspaces: sql<number>`(count(distinct ${outcomeContributor}) filter (where ${inQuarter}))::int`,
      })
      .from(outcomes)
      .where(and(inArray(outcomes.kind, [...ACTIVITY_KINDS]), withinDays(ACTIVITY_WINDOW_DAYS)))
      .groupBy(outcomes.investorId)
      .having(passesThreshold),
  ]);
  const features = await activityFeatures(intent.map((i) => i.investorId));

  const investors: Record<string, InvestorEvidence> = {};
  const entry = (id: string): InvestorEvidence => (investors[id] ??= { response: null, intent: null });
  for (const r of response) entry(r.investorId).response = { contacts: r.contacts, replies: r.replies, workspaces: r.workspaces };
  for (const i of intent) {
    entry(i.investorId).intent = {
      events: i.events,
      workspaces: i.workspaces,
      recentEvents: i.recentEvents,
      activeThisQuarter: meetsEvidenceThreshold({ outcomes: i.quarterEvents, workspaces: i.quarterWorkspaces }),
      byStage: features.get(i.investorId)?.byStage ?? {},
      bySector: features.get(i.investorId)?.bySector ?? {},
    };
  }
  return { baseReplyRate: baseReplyRate(base?.replies ?? 0, base?.contacts ?? 0), investors };
}
