import { describe, expect, it } from "vitest";
import {
  deriveApplicationOutcomes,
  deriveDealOutcomes,
  deriveRaiseCardOutcomes,
  type DerivedOutcome,
  type RaiseCardActivity,
} from "./derive";

const now = new Date("2026-12-14T12:00:00Z");
const day = (iso: string) => new Date(`${iso}T09:00:00Z`);

const card: RaiseCardActivity = {
  stage: "target",
  stageChangedAt: day("2026-10-01"),
  stageEvents: [],
  firstContactAt: null,
  firstReplyAt: null,
  outreach: { inboundAt: null, outboundAt: null, meetingAt: null },
  submissions: [],
};

function kinds(outcomes: DerivedOutcome[]): Record<string, string> {
  return Object.fromEntries(outcomes.map((o) => [o.kind, o.at.toISOString().slice(0, 10)]));
}

describe("deriveRaiseCardOutcomes", () => {
  it("records nothing for a card still in Target", () => {
    expect(deriveRaiseCardOutcomes(card, now)).toEqual([]);
  });

  it("waits 30 days after first contact, then records no reply", () => {
    const contacted = { ...card, stage: "deck_sent" as const, stageChangedAt: day("2026-11-20"), firstContactAt: day("2026-11-20") };
    expect(deriveRaiseCardOutcomes(contacted, now)).toEqual([]);
    const waited = { ...contacted, stageChangedAt: day("2026-11-01"), firstContactAt: day("2026-11-01") };
    expect(kinds(deriveRaiseCardOutcomes(waited, now))).toEqual({ no_reply: "2026-12-01" });
  });

  it("counts outbound outreach and submissions as contact", () => {
    const emailed = { ...card, outreach: { ...card.outreach, outboundAt: day("2026-10-02") } };
    expect(kinds(deriveRaiseCardOutcomes(emailed, now))).toEqual({ no_reply: "2026-11-01" });
    const submitted = { ...card, submissions: [{ status: "submitted" as const, submittedOn: "2026-10-05", respondedOn: null }] };
    expect(kinds(deriveRaiseCardOutcomes(submitted, now))).toEqual({ no_reply: "2026-11-04" });
  });

  it("records reply and meeting from the first move to Meeting, even after moving back", () => {
    const history = {
      ...card,
      stage: "deck_sent" as const,
      stageChangedAt: day("2026-11-10"),
      firstContactAt: day("2026-10-01"),
      stageEvents: [
        { stage: "deck_sent" as const, at: day("2026-10-01") },
        { stage: "meeting" as const, at: day("2026-10-20") },
        { stage: "deck_sent" as const, at: day("2026-11-10") },
      ],
    };
    expect(kinds(deriveRaiseCardOutcomes(history, now))).toEqual({ reply: "2026-10-20", meeting: "2026-10-20" });
  });

  it("records investment on Committed and pass on Passed", () => {
    const committed = { ...card, stage: "committed" as const, stageChangedAt: day("2026-12-01") };
    expect(kinds(deriveRaiseCardOutcomes(committed, now))).toEqual({ reply: "2026-12-01", meeting: "2026-12-01", investment: "2026-12-01" });
    const passed = { ...card, stage: "passed" as const, stageChangedAt: day("2026-12-02") };
    expect(kinds(deriveRaiseCardOutcomes(passed, now))).toEqual({ reply: "2026-12-02", pass: "2026-12-02" });
  });

  it("takes replies and meetings from outreach, dated by the earliest", () => {
    const logged = {
      ...card,
      firstContactAt: day("2026-09-01"),
      outreach: { inboundAt: day("2026-09-10"), outboundAt: day("2026-09-01"), meetingAt: day("2026-09-20") },
    };
    expect(kinds(deriveRaiseCardOutcomes(logged, now))).toEqual({ reply: "2026-09-10", meeting: "2026-09-20" });
  });

  it("takes replies, meetings and passes from submissions", () => {
    const answered = {
      ...card,
      submissions: [
        { status: "meeting" as const, submittedOn: "2026-09-01", respondedOn: "2026-09-08" },
        { status: "passed" as const, submittedOn: "2026-10-01", respondedOn: null },
        { status: "no_response" as const, submittedOn: "2026-08-01", respondedOn: "2026-08-30" },
      ],
    };
    expect(kinds(deriveRaiseCardOutcomes(answered, now))).toEqual({ reply: "2026-09-08", meeting: "2026-09-08", pass: "2026-10-01" });
  });

  it("never records both reply and no reply", () => {
    const late = { ...card, firstContactAt: day("2026-01-01"), outreach: { ...card.outreach, inboundAt: day("2026-06-01") } };
    expect(deriveRaiseCardOutcomes(late, now).map((o) => o.kind)).toEqual(["reply"]);
  });
});

describe("deriveDealOutcomes", () => {
  const at = day("2026-11-01");

  it("records nothing before diligence", () => {
    expect(deriveDealOutcomes({ stage: "inbound", stageChangedAt: at, passedAt: null })).toEqual([]);
    expect(deriveDealOutcomes({ stage: "screening", stageChangedAt: at, passedAt: null })).toEqual([]);
  });

  it("records a meeting from diligence, IC and term sheet, and an investment on close", () => {
    for (const stage of ["diligence", "ic", "term_sheet"] as const) {
      expect(deriveDealOutcomes({ stage, stageChangedAt: at, passedAt: null })).toEqual([{ kind: "meeting", at }]);
    }
    expect(deriveDealOutcomes({ stage: "closed", stageChangedAt: at, passedAt: null })).toEqual([
      { kind: "meeting", at },
      { kind: "investment", at },
    ]);
  });

  it("records a pass when it was passed on", () => {
    const passedAt = day("2026-11-05");
    expect(deriveDealOutcomes({ stage: "passed", stageChangedAt: at, passedAt })).toEqual([{ kind: "pass", at: passedAt }]);
    expect(deriveDealOutcomes({ stage: "passed", stageChangedAt: at, passedAt: null })).toEqual([{ kind: "pass", at }]);
  });
});

describe("deriveApplicationOutcomes", () => {
  const submittedAt = day("2026-10-01");
  const updatedAt = day("2026-10-10");

  it("records no reply for an application left New for 30 days", () => {
    expect(deriveApplicationOutcomes({ status: "new", submittedAt: day("2026-12-01"), updatedAt }, now)).toEqual([]);
    expect(kinds(deriveApplicationOutcomes({ status: "new", submittedAt, updatedAt }, now))).toEqual({ no_reply: "2026-10-31" });
  });

  it("treats any decision as a reply", () => {
    for (const status of ["screening", "more_info_requested"] as const) {
      expect(kinds(deriveApplicationOutcomes({ status, submittedAt, updatedAt }, now))).toEqual({ reply: "2026-10-10" });
    }
  });

  it("adds a meeting from diligence, an investment when invested and a pass when passed", () => {
    expect(kinds(deriveApplicationOutcomes({ status: "diligence", submittedAt, updatedAt }, now))).toEqual({
      reply: "2026-10-10",
      meeting: "2026-10-10",
    });
    expect(kinds(deriveApplicationOutcomes({ status: "invested", submittedAt, updatedAt }, now))).toEqual({
      reply: "2026-10-10",
      meeting: "2026-10-10",
      investment: "2026-10-10",
    });
    expect(kinds(deriveApplicationOutcomes({ status: "passed", submittedAt, updatedAt }, now))).toEqual({
      reply: "2026-10-10",
      pass: "2026-10-10",
    });
  });
});
