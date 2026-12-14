import { describe, expect, it } from "vitest";
import {
  CONTRIBUTOR_SEPARATOR,
  contributorKey,
  investorRecordKey,
  outcomeDedupeHash,
  outcomeRows,
  raiseRecordKey,
  type OutcomeSourceRecord,
} from "./dedupe";

const workspaceA = "6f1c2a7e-1111-4c8b-9a7e-000000000001";
const workspaceB = "6f1c2a7e-2222-4c8b-9a7e-000000000002";
const cardId = "0b5d7f3e-3333-4f1a-8c2d-000000000003";

describe("dedupe hash", () => {
  const identity = { investorId: "ORG-00001", workspaceId: workspaceA, record: raiseRecordKey(cardId), kind: "reply" as const };

  it("is stable for the same record and kind", () => {
    expect(outcomeDedupeHash(identity)).toBe(outcomeDedupeHash({ ...identity }));
    expect(outcomeDedupeHash(identity)).toMatch(/^[0-9a-f]{16}\.[0-9a-f]{64}$/);
  });

  it("differs by kind and by record", () => {
    expect(outcomeDedupeHash(identity)).not.toBe(outcomeDedupeHash({ ...identity, kind: "meeting" }));
    expect(outcomeDedupeHash(identity)).not.toBe(outcomeDedupeHash({ ...identity, record: investorRecordKey(cardId) }));
  });

  it("starts with the contributor, so workspaces can be counted per investor", () => {
    const contributor = (hash: string) => hash.split(CONTRIBUTOR_SEPARATOR)[0];
    const hash = outcomeDedupeHash(identity);
    expect(contributor(hash)).toBe(contributorKey("ORG-00001", workspaceA));
    expect(contributor(outcomeDedupeHash({ ...identity, kind: "meeting" }))).toBe(contributor(hash));
    expect(contributor(outcomeDedupeHash({ ...identity, workspaceId: workspaceB }))).not.toBe(contributor(hash));
  });

  it("hides the workspace: the same workspace has a different key on every investor", () => {
    expect(contributorKey("ORG-00001", workspaceA)).not.toBe(contributorKey("ORG-00002", workspaceA));
    expect(contributorKey("ORG-00001", workspaceA)).not.toContain(workspaceA.slice(0, 8));
  });
});

describe("outcomeRows", () => {
  const record: OutcomeSourceRecord = {
    investorId: "ORG-00001",
    workspaceId: workspaceA,
    source: "raise",
    record: raiseRecordKey(cardId),
    stage: "seed",
    sector: "AI",
    country: "Germany",
    matchScore: 73,
  };

  it("builds rows with coarse features, a bucketed score and the day", () => {
    const [row] = outcomeRows(record, [{ kind: "meeting", at: new Date("2026-12-03T15:30:00Z") }]);
    expect(row).toMatchObject({
      investorId: "ORG-00001",
      kind: "meeting",
      source: "raise",
      stage: "seed",
      sector: "AI",
      country: "Germany",
      matchScore: 70,
      pairedHash: null,
    });
    expect(row?.createdAt.toISOString()).toBe("2026-12-03T00:00:00.000Z");
    expect(row?.dedupeHash).toBe(outcomeDedupeHash({ investorId: "ORG-00001", workspaceId: workspaceA, record: record.record, kind: "meeting" }));
  });

  it("pairs a reply with the same record's no reply, both ways", () => {
    const at = new Date("2026-12-03T00:00:00Z");
    const [reply] = outcomeRows(record, [{ kind: "reply", at }]);
    const [noReply] = outcomeRows(record, [{ kind: "no_reply", at }]);
    expect(reply?.pairedHash).toBe(noReply?.dedupeHash);
    expect(noReply?.pairedHash).toBe(reply?.dedupeHash);
  });
});
