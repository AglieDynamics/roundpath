import "server-only";
import { and, asc, between, eq, exists, gte, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import type { Db, Tx } from "@/db";
import {
  applications,
  companies,
  deals,
  investors,
  outreach,
  raiseInvestors,
  raiseStageEvents,
  rounds,
  submissions,
  subscriptions,
  workspaceMembers,
  workspaces,
} from "@/db/schema";
import type { BillingStatus, WorkspaceKind } from "@/lib/entitlements";
import type { PlanId } from "@/lib/plans";
import type { OutreachDirection } from "@/lib/raise/outreach-kinds";
import type { RaiseStage } from "@/lib/taxonomy";
import {
  deriveApplicationOutcomes,
  deriveDealOutcomes,
  deriveRaiseCardOutcomes,
  type DerivedOutcome,
  type RaiseCardActivity,
} from "./derive";
import { investorRecordKey, raiseRecordKey, type OutcomeSourceRecord } from "./dedupe";
import { NO_REPLY_AFTER_DAYS, addDays, type OutcomeSource } from "./model";
import { countedParty, type ContributorStanding } from "./parties";
import { batches } from "./record";

type Executor = Db | Tx;

/** A source record and the outcomes it has earned. */
export type SourceOutcomes = { record: OutcomeSourceRecord; derived: DerivedOutcome[] };

/** Every source the rollup reads; a rebuild replaces all outcomes from these. */
export const ROLLUP_SOURCES: readonly OutcomeSource[] = ["raise", "portfolio", "application"];

/** Which records a rollup reads: all of them, those changed since a moment, or given board cards. */
export type SourceScope = { kind: "all" } | { kind: "changed"; since: Date } | { kind: "cards"; ids: readonly string[] };

const INBOUND: OutreachDirection = "inbound";
const OUTBOUND: OutreachDirection = "outbound";

/** Records are learned from real workspaces only, about investors still in the directory. */
const realWorkspace = isNull(workspaces.sandboxOf);
const listedInvestor = eq(investors.optedOut, false);

/**
 * Contacts made in this span reach the no-reply mark between `since` and `now`, so a rollup
 * re-reads them even though nothing about them changed.
 */
function noReplyDueSpan(since: Date, now: Date): [Date, Date] {
  return [addDays(since, -NO_REPLY_AFTER_DAYS), addDays(now, -NO_REPLY_AFTER_DAYS)];
}

/** The UTC calendar day of a moment, as YYYY-MM-DD (submission dates are calendar days). */
function toYmd(at: Date): string {
  return at.toISOString().slice(0, 10);
}

/** The workspace's earliest owner member: the person it counts as (see parties.ts). */
function workspaceOwner(db: Executor) {
  return db
    .select({ userId: workspaceMembers.userId })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaces.id), eq(workspaceMembers.role, "owner")))
    .orderBy(asc(workspaceMembers.createdAt), asc(workspaceMembers.userId))
    .limit(1);
}

/**
 * Cards a rollup re-reads. Besides cards whose own records changed or reach the no-reply mark,
 * that is every card of a workspace whose subscription or settings changed or that gained a
 * member, since its standing as a party, and so its contributor key, may have changed.
 */
function cardScope(db: Executor, scope: SourceScope, now: Date): SQL | undefined {
  if (scope.kind === "all") return undefined;
  if (scope.kind === "cards") return inArray(raiseInvestors.id, [...scope.ids]);
  const { since } = scope;
  const [from, to] = noReplyDueSpan(since, now);
  return or(
    gte(raiseInvestors.updatedAt, since),
    gte(workspaces.updatedAt, since),
    gte(subscriptions.updatedAt, since),
    exists(
      db
        .select({ one: sql`1` })
        .from(workspaceMembers)
        .where(and(eq(workspaceMembers.workspaceId, workspaces.id), gte(workspaceMembers.createdAt, since))),
    ),
    between(raiseInvestors.firstContactAt, from, to),
    exists(
      db
        .select({ one: sql`1` })
        .from(outreach)
        .where(
          and(
            eq(outreach.raiseInvestorId, raiseInvestors.id),
            or(gte(outreach.createdAt, since), between(outreach.occurredAt, from, to)),
          ),
        ),
    ),
    exists(
      db
        .select({ one: sql`1` })
        .from(submissions)
        .where(
          and(
            eq(submissions.raiseInvestorId, raiseInvestors.id),
            or(gte(submissions.updatedAt, since), between(submissions.submittedOn, toYmd(from), toYmd(to))),
          ),
        ),
    ),
  );
}

type CardRow = {
  id: string;
  workspaceKind: WorkspaceKind;
  plan: PlanId | null;
  status: BillingStatus | null;
  ownerId: string | null;
  investorId: string;
  stage: RaiseStage;
  stageChangedAt: Date;
  firstContactAt: Date | null;
  firstReplyAt: Date | null;
  matchScore: number | null;
  roundStage: OutcomeSourceRecord["stage"];
  sectors: string[] | null;
  country: string | null;
};

type CardHistory = {
  stageEvents: { stage: RaiseStage; at: Date }[];
  outreach: RaiseCardActivity["outreach"];
  submissions: RaiseCardActivity["submissions"][number][];
};

const emptyHistory = (): CardHistory => ({
  stageEvents: [],
  outreach: { inboundAt: null, outboundAt: null, meetingAt: null },
  submissions: [],
});

/** Stage history, outreach and submissions for a batch of cards, keyed by card id. */
async function cardHistories(db: Executor, cards: readonly CardRow[]): Promise<Map<string, CardHistory>> {
  const ids = cards.map((c) => c.id);
  const [events, logged, linkedSubmissions] = await Promise.all([
    db
      .select({ cardId: raiseStageEvents.raiseInvestorId, stage: raiseStageEvents.toStage, at: raiseStageEvents.at })
      .from(raiseStageEvents)
      .where(inArray(raiseStageEvents.raiseInvestorId, ids)),
    db
      .select({
        cardId: outreach.raiseInvestorId,
        inboundAt: sql<Date | null>`min(${outreach.occurredAt}) filter (where ${eq(outreach.direction, INBOUND)})`.mapWith(outreach.occurredAt),
        outboundAt: sql<Date | null>`min(${outreach.occurredAt}) filter (where ${and(eq(outreach.direction, OUTBOUND), ne(outreach.kind, "note"))})`.mapWith(
          outreach.occurredAt,
        ),
        meetingAt: sql<Date | null>`min(${outreach.occurredAt}) filter (where ${eq(outreach.kind, "meeting")})`.mapWith(outreach.occurredAt),
      })
      .from(outreach)
      .where(inArray(outreach.raiseInvestorId, ids))
      .groupBy(outreach.raiseInvestorId),
    db
      .select({
        cardId: submissions.raiseInvestorId,
        status: submissions.status,
        submittedOn: submissions.submittedOn,
        respondedOn: submissions.respondedOn,
      })
      .from(submissions)
      .where(inArray(submissions.raiseInvestorId, ids)),
  ]);

  const histories = new Map(ids.map((id) => [id, emptyHistory()]));
  for (const e of events) histories.get(e.cardId)?.stageEvents.push({ stage: e.stage, at: e.at });
  for (const o of logged) {
    const history = histories.get(o.cardId);
    if (history) history.outreach = { inboundAt: o.inboundAt, outboundAt: o.outboundAt, meetingAt: o.meetingAt };
  }
  for (const s of linkedSubmissions) {
    if (s.cardId) histories.get(s.cardId)?.submissions.push({ status: s.status, submittedOn: s.submittedOn, respondedOn: s.respondedOn });
  }
  return histories;
}

function cardStanding(card: CardRow): ContributorStanding {
  return {
    workspaceKind: card.workspaceKind,
    subscription: card.plan && card.status ? { plan: card.plan, status: card.status } : null,
    ownerId: card.ownerId,
  };
}

/**
 * Raise board cards linked to a directory investor, with the outcomes each has earned and the
 * party behind them (the workspace's owner, when it counts as one). The outcomes carry the
 * round's stage and the company's primary sector and country.
 */
export async function raiseCardOutcomes(db: Executor, scope: SourceScope, now: Date): Promise<SourceOutcomes[]> {
  const cards: CardRow[] = await db
    .select({
      id: raiseInvestors.id,
      workspaceKind: workspaces.kind,
      plan: subscriptions.plan,
      status: subscriptions.status,
      ownerId: sql<string | null>`(${workspaceOwner(db)})`,
      investorId: investors.id,
      stage: raiseInvestors.stage,
      stageChangedAt: raiseInvestors.stageChangedAt,
      firstContactAt: raiseInvestors.firstContactAt,
      firstReplyAt: raiseInvestors.firstReplyAt,
      matchScore: raiseInvestors.matchScore,
      roundStage: rounds.stage,
      sectors: companies.sectors,
      country: companies.country,
    })
    .from(raiseInvestors)
    .innerJoin(workspaces, eq(workspaces.id, raiseInvestors.workspaceId))
    .leftJoin(subscriptions, eq(subscriptions.workspaceId, workspaces.id))
    .innerJoin(investors, eq(investors.id, raiseInvestors.investorId))
    .innerJoin(rounds, eq(rounds.id, raiseInvestors.roundId))
    .leftJoin(companies, eq(companies.workspaceId, raiseInvestors.workspaceId))
    .where(and(realWorkspace, listedInvestor, cardScope(db, scope, now)));

  const out: SourceOutcomes[] = [];
  for (const batch of batches(cards)) {
    const histories = await cardHistories(db, batch);
    for (const card of batch) {
      const history = histories.get(card.id);
      if (!history) continue;
      out.push({
        record: {
          investorId: card.investorId,
          party: countedParty(cardStanding(card)),
          source: "raise",
          record: raiseRecordKey(card.id),
          stage: card.roundStage,
          sector: card.sectors?.[0] ?? null,
          country: card.country,
          matchScore: card.matchScore,
        },
        derived: deriveRaiseCardOutcomes(
          {
            stage: card.stage,
            stageChangedAt: card.stageChangedAt,
            firstContactAt: card.firstContactAt,
            firstReplyAt: card.firstReplyAt,
            ...history,
          },
          now,
        ),
      });
    }
  }
  return out;
}

/** Investor workspaces that manage a directory record (the join to `investors` requires one). */
const linkedInvestorWorkspace = and(eq(workspaces.kind, "investor"), realWorkspace, listedInvestor);

/**
 * Deals and pitch applications in investor workspaces linked to a directory investor, with
 * the outcomes each has earned. They are the investor's own record, so they never count
 * towards a party (see parties.ts); the outcomes carry the company's stage, primary sector
 * and country, and no match score (Match is founder-side).
 */
export async function investorSideOutcomes(db: Executor, scope: Exclude<SourceScope, { kind: "cards" }>, now: Date): Promise<SourceOutcomes[]> {
  const since = scope.kind === "changed" ? scope.since : null;
  const dueSpan = since ? noReplyDueSpan(since, now) : null;
  const [dealRows, applicationRows] = await Promise.all([
    db
      .select({
        id: deals.id,
        applicationId: deals.applicationId,
        investorId: investors.id,
        stage: deals.stage,
        stageChangedAt: deals.stageChangedAt,
        passedAt: deals.passedAt,
        companyStage: deals.companyStage,
        sectors: deals.sectors,
        country: deals.country,
      })
      .from(deals)
      .innerJoin(workspaces, eq(workspaces.id, deals.workspaceId))
      .innerJoin(investors, eq(investors.id, workspaces.directoryInvestorId))
      .where(and(linkedInvestorWorkspace, since ? or(gte(deals.updatedAt, since), gte(workspaces.updatedAt, since)) : undefined)),
    db
      .select({
        id: applications.id,
        investorId: investors.id,
        status: applications.status,
        submittedAt: applications.submittedAt,
        updatedAt: applications.updatedAt,
        stage: applications.stage,
        sectors: applications.sectors,
        country: applications.country,
      })
      .from(applications)
      .innerJoin(workspaces, eq(workspaces.id, applications.workspaceId))
      .innerJoin(investors, eq(investors.id, workspaces.directoryInvestorId))
      .where(
        and(
          linkedInvestorWorkspace,
          since && dueSpan
            ? or(
                gte(applications.updatedAt, since),
                gte(workspaces.updatedAt, since),
                and(eq(applications.status, "new"), between(applications.submittedAt, ...dueSpan)),
              )
            : undefined,
        ),
      ),
  ]);

  return [
    ...dealRows.map((d) => ({
      record: {
        investorId: d.investorId,
        party: null,
        source: "portfolio" as const,
        record: investorRecordKey(d.applicationId ?? d.id),
        stage: d.companyStage,
        sector: d.sectors[0] ?? null,
        country: d.country,
        matchScore: null,
      },
      derived: deriveDealOutcomes(d),
    })),
    ...applicationRows.map((a) => ({
      record: {
        investorId: a.investorId,
        party: null,
        source: "application" as const,
        record: investorRecordKey(a.id),
        stage: a.stage,
        sector: a.sectors[0] ?? null,
        country: a.country,
        matchScore: null,
      },
      derived: deriveApplicationOutcomes(a, now),
    })),
  ];
}
