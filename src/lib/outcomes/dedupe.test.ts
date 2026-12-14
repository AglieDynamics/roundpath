import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  UNCOUNTED_CONTRIBUTOR,
  contributorKey,
  dedupeHashPrefix,
  investorRecordKey,
  outcomeDedupeHash,
  outcomeRows,
  raiseRecordKey,
  type OutcomeSourceRecord,
} from "./dedupe";
import { deriveOutcomeKey } from "./keys";

const key = deriveOutcomeKey(Buffer.alloc(32, 7).toString("base64"));
const otherKey = deriveOutcomeKey(Buffer.alloc(32, 8).toString("base64"));
const partyA = "user-a";
const partyB = "user-b";
const cardId = "0b5d7f3e-3333-4f1a-8c2d-000000000003";

const sha256 = (input: string) => createHash("sha256").update(input).digest("hex");

describe("dedupe hash", () => {
  const identity = { investorId: "ORG-00001", record: raiseRecordKey(cardId), kind: "reply" as const };

  it("is stable for the same investor, record and kind, and starts with the key id", () => {
    expect(outcomeDedupeHash(key, identity)).toBe(outcomeDedupeHash(key, { ...identity }));
    expect(outcomeDedupeHash(key, identity)).toMatch(/^[0-9a-f]{12}:[0-9a-f]{64}$/);
    expect(outcomeDedupeHash(key, identity).startsWith(dedupeHashPrefix(key))).toBe(true);
  });

  it("differs by kind, record and investor", () => {
    const hash = outcomeDedupeHash(key, identity);
    expect(hash).not.toBe(outcomeDedupeHash(key, { ...identity, kind: "meeting" }));
    expect(hash).not.toBe(outcomeDedupeHash(key, { ...identity, record: investorRecordKey(cardId) }));
    expect(hash).not.toBe(outcomeDedupeHash(key, { ...identity, investorId: "ORG-00002" }));
  });

  it("is keyed: another key gives another hash, and the old unkeyed hashes don't match", () => {
    expect(outcomeDedupeHash(otherKey, identity)).not.toBe(outcomeDedupeHash(key, identity));
    expect(outcomeDedupeHash(otherKey, identity).startsWith(dedupeHashPrefix(key))).toBe(false);
    const [, mac] = outcomeDedupeHash(key, identity).split(":");
    expect(mac).not.toBe(sha256(`${identity.record}:${identity.kind}`));
    expect(mac).not.toBe(sha256(`event:${identity.investorId}:${identity.record}:${identity.kind}`));
  });
});

describe("contributorKey", () => {
  it("is stable per investor and party, and hides the party", () => {
    expect(contributorKey(key, "ORG-00001", partyA)).toBe(contributorKey(key, "ORG-00001", partyA));
    expect(contributorKey(key, "ORG-00001", partyA)).toMatch(/^[0-9a-f]{64}$/);
    expect(contributorKey(key, "ORG-00001", partyA)).not.toBe(sha256(`party:ORG-00001:${partyA}`));
  });

  it("tells parties apart, and gives one party a different key on every investor", () => {
    expect(contributorKey(key, "ORG-00001", partyA)).not.toBe(contributorKey(key, "ORG-00001", partyB));
    expect(contributorKey(key, "ORG-00001", partyA)).not.toBe(contributorKey(key, "ORG-00002", partyA));
  });

  it("marks a contributor without a party as uncounted", () => {
    expect(contributorKey(key, "ORG-00001", null)).toBe(UNCOUNTED_CONTRIBUTOR);
  });
});

describe("outcomeRows", () => {
  const record: OutcomeSourceRecord = {
    investorId: "ORG-00001",
    party: partyA,
    source: "raise",
    record: raiseRecordKey(cardId),
    stage: "seed",
    sector: "AI",
    country: "Germany",
    matchScore: 73,
  };

  it("builds rows with coarse features, a bucketed score, the day and the contributor key", () => {
    const [row] = outcomeRows(key, record, [{ kind: "meeting", at: new Date("2026-12-03T15:30:00Z") }]);
    expect(row).toMatchObject({
      investorId: "ORG-00001",
      kind: "meeting",
      source: "raise",
      stage: "seed",
      sector: "AI",
      country: "Germany",
      matchScore: 70,
      contributorKey: contributorKey(key, "ORG-00001", partyA),
      pairedHash: null,
    });
    expect(row?.createdAt.toISOString()).toBe("2026-12-03T00:00:00.000Z");
    expect(row?.dedupeHash).toBe(outcomeDedupeHash(key, { investorId: "ORG-00001", record: record.record, kind: "meeting" }));
  });

  it("keeps who recorded it out of the dedupe hash", () => {
    const at = new Date("2026-12-03T00:00:00Z");
    const [mine] = outcomeRows(key, record, [{ kind: "reply", at }]);
    const [theirs] = outcomeRows(key, { ...record, party: partyB }, [{ kind: "reply", at }]);
    const [uncounted] = outcomeRows(key, { ...record, party: null }, [{ kind: "reply", at }]);
    expect(theirs?.dedupeHash).toBe(mine?.dedupeHash);
    expect(uncounted?.dedupeHash).toBe(mine?.dedupeHash);
    expect(theirs?.contributorKey).not.toBe(mine?.contributorKey);
    expect(uncounted?.contributorKey).toBe(UNCOUNTED_CONTRIBUTOR);
  });

  it("pairs a reply with the same record's no reply, both ways", () => {
    const at = new Date("2026-12-03T00:00:00Z");
    const [reply] = outcomeRows(key, record, [{ kind: "reply", at }]);
    const [noReply] = outcomeRows(key, record, [{ kind: "no_reply", at }]);
    expect(reply?.pairedHash).toBe(noReply?.dedupeHash);
    expect(noReply?.pairedHash).toBe(reply?.dedupeHash);
  });
});
