/**
 * Outcome identity and the rows the recorder writes. Pure (Node's crypto only), so the hashing
 * is unit-tested; used on the server.
 *
 * Both values are keyed with the outcome key (keys.ts), so neither can be recomputed from known
 * ids without the app's secret:
 * - dedupe hash: "<key id>:<HMAC of the investor, the source record and the kind>", so one
 *   record earns each kind once. It says nothing about who recorded it.
 * - contributor key: HMAC of the investor and the party (parties.ts), so the rollup can count
 *   the independent parties behind an investor's outcomes without storing who they are. Keyed
 *   with the investor, one party looks different on every investor, so outcome rows cannot be
 *   grouped into one party's history. Contributors that are not a party get
 *   UNCOUNTED_CONTRIBUTOR: their outcomes count, but not towards any party.
 */
import type { CompanyStage } from "@/lib/taxonomy";
import type { DerivedOutcome } from "./derive";
import { outcomeHmac, type OutcomeKey } from "./keys";
import { matchScoreBucket, outcomeDay, type OutcomeKind, type OutcomeSource } from "./model";

/** Contributor key of an outcome whose contributor is not a party. */
export const UNCOUNTED_CONTRIBUTOR = "uncounted";

/**
 * The record an outcome came from. Investor-side outcomes are keyed by the pitch application
 * when the deal came from one, so the deal and its application count once between them.
 */
export type OutcomeRecordKey = `raise:${string}` | `investor:${string}`;

export function raiseRecordKey(raiseInvestorId: string): OutcomeRecordKey {
  return `raise:${raiseInvestorId}`;
}

/** `applicationOrDealId`: the application's id, or the deal's when it came from no application. */
export function investorRecordKey(applicationOrDealId: string): OutcomeRecordKey {
  return `investor:${applicationOrDealId}`;
}

/** Every dedupe hash made under this key starts with this; any other hash is stale. */
export function dedupeHashPrefix(key: OutcomeKey): string {
  return `${key.id}:`;
}

export type OutcomeIdentity = { investorId: string; record: OutcomeRecordKey; kind: OutcomeKind };

export function outcomeDedupeHash(key: OutcomeKey, { investorId, record, kind }: OutcomeIdentity): string {
  return `${dedupeHashPrefix(key)}${outcomeHmac(key, `event:${investorId}:${record}:${kind}`)}`;
}

/** The contributor key for a party's outcomes with an investor; UNCOUNTED_CONTRIBUTOR without a party. */
export function contributorKey(key: OutcomeKey, investorId: string, party: string | null): string {
  return party === null ? UNCOUNTED_CONTRIBUTOR : outcomeHmac(key, `party:${investorId}:${party}`);
}

/** A source record and the coarse features its outcomes carry. */
export type OutcomeSourceRecord = {
  investorId: string;
  /** The party behind the record (see parties.ts), or null when its workspace does not count as one. */
  party: string | null;
  source: OutcomeSource;
  record: OutcomeRecordKey;
  stage: CompanyStage | null;
  sector: string | null;
  country: string | null;
  matchScore: number | null;
};

export type OutcomeRow = {
  investorId: string;
  kind: OutcomeKind;
  source: OutcomeSource;
  stage: CompanyStage | null;
  sector: string | null;
  country: string | null;
  matchScore: number | null;
  dedupeHash: string;
  contributorKey: string;
  createdAt: Date;
  /**
   * For a reply, the same record's no-reply hash (which the reply replaces); for a no reply,
   * the reply hash (which keeps it from being recorded). Null for other kinds.
   */
  pairedHash: string | null;
};

const PAIRED_KIND: Partial<Record<OutcomeKind, OutcomeKind>> = { reply: "no_reply", no_reply: "reply" };

export function outcomeRows(key: OutcomeKey, record: OutcomeSourceRecord, derived: readonly DerivedOutcome[]): OutcomeRow[] {
  const identity = { investorId: record.investorId, record: record.record };
  const contributor = contributorKey(key, record.investorId, record.party);
  return derived.map(({ kind, at }) => {
    const paired = PAIRED_KIND[kind];
    return {
      investorId: record.investorId,
      kind,
      source: record.source,
      stage: record.stage,
      sector: record.sector,
      country: record.country,
      matchScore: matchScoreBucket(record.matchScore),
      dedupeHash: outcomeDedupeHash(key, { ...identity, kind }),
      contributorKey: contributor,
      createdAt: outcomeDay(at),
      pairedHash: paired ? outcomeDedupeHash(key, { ...identity, kind: paired }) : null,
    };
  });
}
