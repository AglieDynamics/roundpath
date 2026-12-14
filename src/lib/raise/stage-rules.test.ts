import { describe, expect, it } from "vitest";
import {
  FUNNEL_STAGES,
  funnelIndex,
  isMeetingOrLater,
  isRaiseStage,
  isReplyStage,
  planStageChange,
  suggestsDeckSent,
  type StageCardState,
} from "./stage-rules";

const fresh: StageCardState = { stage: "target", firstContactAt: null, firstReplyAt: null };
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

describe("isReplyStage", () => {
  it("counts Meeting and later, and Passed, as the investor answering", () => {
    expect(isReplyStage("deck_sent")).toBe(false);
    expect(isReplyStage("meeting")).toBe(true);
    expect(isReplyStage("committed")).toBe(true);
    expect(isReplyStage("passed")).toBe(true);
  });
});

describe("planStageChange", () => {
  it("returns null when the stage does not change", () => {
    expect(planStageChange(fresh, "target")).toBeNull();
  });

  it("marks first contact when a card first leaves Target", () => {
    expect(planStageChange(fresh, "intro_requested")).toEqual({ setFirstContactAt: true, setFirstReplyAt: false });
  });

  it("keeps the first contact after the card went back to Target", () => {
    expect(planStageChange({ ...fresh, firstContactAt: earlier }, "deck_sent")?.setFirstContactAt).toBe(false);
  });

  it("marks the first reply on reaching Meeting", () => {
    const plan = planStageChange({ ...fresh, stage: "deck_sent", firstContactAt: earlier }, "meeting");
    expect(plan).toEqual({ setFirstContactAt: false, setFirstReplyAt: true });
  });

  it("keeps the first reply when the card moves on", () => {
    const plan = planStageChange({ ...fresh, stage: "meeting", firstContactAt: earlier, firstReplyAt: earlier }, "committed");
    expect(plan?.setFirstReplyAt).toBe(false);
  });

  it("treats Passed as a reply", () => {
    expect(planStageChange({ ...fresh, stage: "deck_sent", firstContactAt: earlier }, "passed")?.setFirstReplyAt).toBe(true);
  });

  it("sets contact and reply together when a card jumps from Target", () => {
    expect(planStageChange(fresh, "meeting")).toEqual({ setFirstContactAt: true, setFirstReplyAt: true });
  });

  it("does nothing new when a card moves back to Target", () => {
    expect(planStageChange({ ...fresh, stage: "deck_sent", firstContactAt: earlier }, "target")).toEqual({
      setFirstContactAt: false,
      setFirstReplyAt: false,
    });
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
