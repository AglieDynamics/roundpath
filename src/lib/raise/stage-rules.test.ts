import { describe, expect, it } from "vitest";
import {
  FUNNEL_STAGES,
  funnelIndex,
  isMeetingOrLater,
  isRaiseStage,
  outcomeDedupeKey,
  outcomesForStage,
  planStageChange,
  suggestsDeckSent,
  type StageCardState,
} from "./stage-rules";

const fresh: StageCardState = { stage: "target", investorId: "ORG-00001", firstContactAt: null, firstReplyAt: null };
const manual: StageCardState = { ...fresh, investorId: null };
const earlier = new Date("2026-11-01T10:00:00Z");

describe("funnel", () => {
  it("orders the seven funnel stages and leaves Passed out", () => {
    expect(FUNNEL_STAGES).toEqual(["target", "intro_requested", "deck_sent", "meeting", "diligence", "term_sheet", "committed"]);
    expect(funnelIndex("passed")).toBe(-1);
    expect(funnelIndex("meeting")).toBe(3);
  });

  it("treats Meeting and every later funnel stage as engaged", () => {
    expect(isMeetingOrLater("deck_sent")).toBe(false);
    expect(isMeetingOrLater("meeting")).toBe(true);
    expect(isMeetingOrLater("committed")).toBe(true);
    expect(isMeetingOrLater("passed")).toBe(false);
  });

  it("recognises stage codes", () => {
    expect(isRaiseStage("term_sheet")).toBe(true);
    expect(isRaiseStage("closed")).toBe(false);
  });
});

describe("outcomesForStage", () => {
  it("records nothing before a meeting", () => {
    expect(outcomesForStage("intro_requested")).toEqual([]);
    expect(outcomesForStage("deck_sent")).toEqual([]);
  });

  it("records a reply and a meeting from Meeting on", () => {
    expect(outcomesForStage("meeting")).toEqual(["reply", "meeting"]);
    expect(outcomesForStage("term_sheet")).toEqual(["reply", "meeting"]);
  });

  it("adds an investment on Committed and a pass on Passed", () => {
    expect(outcomesForStage("committed")).toEqual(["reply", "meeting", "investment"]);
    expect(outcomesForStage("passed")).toEqual(["reply", "pass"]);
  });
});

describe("planStageChange", () => {
  it("returns null when the stage does not change", () => {
    expect(planStageChange(fresh, "target")).toBeNull();
  });

  it("marks first contact and counts an intro when a linked card first leaves Target", () => {
    expect(planStageChange(fresh, "intro_requested")).toEqual({
      setFirstContactAt: true,
      setFirstReplyAt: false,
      countIntro: true,
      outcomes: [],
    });
  });

  it("does not count a second intro after the card went back to Target", () => {
    const plan = planStageChange({ ...fresh, firstContactAt: earlier }, "deck_sent");
    expect(plan?.setFirstContactAt).toBe(false);
    expect(plan?.countIntro).toBe(false);
  });

  it("marks the first reply on reaching Meeting and records reply and meeting", () => {
    const plan = planStageChange({ ...fresh, stage: "deck_sent", firstContactAt: earlier }, "meeting");
    expect(plan).toEqual({ setFirstContactAt: false, setFirstReplyAt: true, countIntro: false, outcomes: ["reply", "meeting"] });
  });

  it("keeps the first reply when the card moves on", () => {
    const plan = planStageChange({ ...fresh, stage: "meeting", firstContactAt: earlier, firstReplyAt: earlier }, "committed");
    expect(plan?.setFirstReplyAt).toBe(false);
    expect(plan?.outcomes).toEqual(["reply", "meeting", "investment"]);
  });

  it("treats Passed as a reply", () => {
    const plan = planStageChange({ ...fresh, stage: "deck_sent", firstContactAt: earlier }, "passed");
    expect(plan?.setFirstReplyAt).toBe(true);
    expect(plan?.outcomes).toEqual(["reply", "pass"]);
  });

  it("sets contact and reply together when a card jumps from Target", () => {
    expect(planStageChange(fresh, "meeting")).toEqual({
      setFirstContactAt: true,
      setFirstReplyAt: true,
      countIntro: true,
      outcomes: ["reply", "meeting"],
    });
  });

  it("tracks timestamps but records no outcomes for manual entries", () => {
    expect(planStageChange(manual, "committed")).toEqual({
      setFirstContactAt: true,
      setFirstReplyAt: true,
      countIntro: false,
      outcomes: [],
    });
  });

  it("does nothing new when a card moves back to Target", () => {
    expect(planStageChange({ ...fresh, stage: "deck_sent", firstContactAt: earlier }, "target")).toEqual({
      setFirstContactAt: false,
      setFirstReplyAt: false,
      countIntro: false,
      outcomes: [],
    });
  });
});

describe("outcomeDedupeKey", () => {
  it("is stable per card and kind", () => {
    expect(outcomeDedupeKey("a1", "reply")).toBe("a1:reply");
    expect(outcomeDedupeKey("a1", "reply")).not.toBe(outcomeDedupeKey("a1", "meeting"));
  });
});

describe("suggestsDeckSent", () => {
  it("suggests Deck sent only before it, and only once a link exists", () => {
    expect(suggestsDeckSent("target", true)).toBe(true);
    expect(suggestsDeckSent("intro_requested", true)).toBe(true);
    expect(suggestsDeckSent("intro_requested", false)).toBe(false);
    expect(suggestsDeckSent("deck_sent", true)).toBe(false);
    expect(suggestsDeckSent("meeting", true)).toBe(false);
    expect(suggestsDeckSent("passed", true)).toBe(false);
  });
});
