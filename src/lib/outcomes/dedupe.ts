/**
 * Outcome identity and the rows the recorder writes. Pure (Node's crypto only), so the hashing
 * is unit-tested; used on the server.
 *
 * The dedupe hash is "<contributor>.<event>":
 * - event: SHA-256 of the source record and the kind, so one record earns each kind once;
 * - contributor: the first 16 hex characters of SHA-256 of the investor and the workspace
 *   that holds the record. It lets the rollup count how many workspaces stand behind an
 *   investor's outcomes (the evidence threshold) without storing the workspace. Salting it
 *   with the investor means the same workspace looks different on every investor, so outcome
 *   rows cannot be grouped into one workspace's history.
 */
import { createHash } from "node:crypto";
import type { CompanyStage } from "@/lib/taxonomy";
import type { DerivedOutcome } from "./derive";
import { matchScoreBucket, outcomeDay, type OutcomeKind, type OutcomeSource } from "./model";

export const CONTRIBUTOR_SEPARATOR = ".";
const CONTRIBUTOR_LENGTH = 16;

function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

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

export function contributorKey(investorId: string, workspaceId: string): string {
  return sha256(`contributor:${investorId}:${workspaceId}`).slice(0, CONTRIBUTOR_LENGTH);
}

export type OutcomeIdentity = { investorId: string; workspaceId: string; record: OutcomeRecordKey; kind: OutcomeKind };

export function outcomeDedupeHash({ investorId, workspaceId, record, kind }: OutcomeIdentity): string {
  return `${contributorKey(investorId, workspaceId)}${CONTRIBUTOR_SEPARATOR}${sha256(`${record}:${kind}`)}`;
}

/** A source record and the coarse features its outcomes carry. */
export type OutcomeSourceRecord = {
  investorId: string;
  /** The workspace that holds the record: the founder's for a board card, the investor's otherwise. */
  workspaceId: string;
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
  createdAt: Date;
  /**
   * For a reply, the same record's no-reply hash (which the reply replaces); for a no reply,
   * the reply hash (which keeps it from being recorded). Null for other kinds.
   */
  pairedHash: string | null;
};

const PAIRED_KIND: Partial<Record<OutcomeKind, OutcomeKind>> = { reply: "no_reply", no_reply: "reply" };

export function outcomeRows(record: OutcomeSourceRecord, derived: readonly DerivedOutcome[]): OutcomeRow[] {
  const identity = { investorId: record.investorId, workspaceId: record.workspaceId, record: record.record };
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
      dedupeHash: outcomeDedupeHash({ ...identity, kind }),
      createdAt: outcomeDay(at),
      pairedHash: paired ? outcomeDedupeHash({ ...identity, kind: paired }) : null,
    };
  });
}
