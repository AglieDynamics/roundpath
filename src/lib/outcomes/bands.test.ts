import { describe, expect, it } from "vitest";
import { COUNT_BAND_FLOORS, bandText, countBand, investorActivity, publishedStats, tallyActivity, type OutcomeGroup } from "./bands";
import { MIN_EVIDENCE_OUTCOMES } from "./model";

describe("countBand", () => {
  it("starts at the evidence threshold", () => {
    expect(COUNT_BAND_FLOORS[0]).toBe(MIN_EVIDENCE_OUTCOMES);
    expect(countBand(0)).toBeNull();
    expect(countBand(4)).toBeNull();
  });

  it("puts counts in 5–9, 10–24 and 25+", () => {
    expect(countBand(5)).toEqual({ min: 5, max: 9 });
    expect(countBand(9)).toEqual({ min: 5, max: 9 });
    expect(countBand(10)).toEqual({ min: 10, max: 24 });
    expect(countBand(24)).toEqual({ min: 10, max: 24 });
    expect(countBand(25)).toEqual({ min: 25, max: null });
    expect(countBand(4000)).toEqual({ min: 25, max: null });
  });

  it("maps a band's floor back to the same band", () => {
    for (const floor of COUNT_BAND_FLOORS) expect(countBand(floor)?.min).toBe(floor);
  });
});

describe("bandText", () => {
  it("writes a range with an en dash, and the top band with a plus", () => {
    expect(bandText({ min: 5, max: 9 })).toBe("5–9");
    expect(bandText({ min: 10, max: 24 })).toBe("10–24");
    expect(bandText({ min: 25, max: null })).toBe("25+");
  });
});

/** `outcomes` of `kind` from each of `parties` (null: an uncounted contributor). */
function groups(kind: OutcomeGroup["kind"], outcomes: number, parties: readonly (string | null)[]): OutcomeGroup[] {
  return parties.map((party) => ({ kind, party, outcomes }));
}

describe("tallyActivity", () => {
  it("counts outcomes and distinct parties per figure, intros across replies and no replies", () => {
    const tally = tallyActivity([...groups("reply", 2, ["a", "b"]), ...groups("no_reply", 3, ["b", "c", null]), ...groups("meeting", 1, ["a"])]);
    expect(tally.intros).toEqual({ outcomes: 13, parties: 3 });
    expect(tally.replies).toEqual({ outcomes: 4, parties: 2 });
    expect(tally.meetings).toEqual({ outcomes: 1, parties: 1 });
    expect(tally.investments).toEqual({ outcomes: 0, parties: 0 });
  });

  it("counts uncounted contributors' outcomes but not as parties", () => {
    expect(tallyActivity(groups("meeting", 10, [null])).meetings).toEqual({ outcomes: 10, parties: 0 });
  });
});

describe("publishedStats", () => {
  it("publishes each figure's band floor once that figure passes the threshold on its own", () => {
    const tally = tallyActivity([...groups("reply", 4, ["a", "b", "c"]), ...groups("meeting", 3, ["a", "b"]), ...groups("pass", 1, ["a", "b", "c"])]);
    // Intros and replies: 12 from 3 parties. Meetings: 6 from 2. Passes: 3 from 3.
    expect(publishedStats(tally)).toEqual({ intros: 10, replies: 10, meetings: 0, passes: 0, investments: 0 });
  });

  it("publishes nothing when one person's workspaces are the only parties", () => {
    // Fifteen outcomes, all from one party: the other workspaces are trials or the same owner.
    const tally = tallyActivity([...groups("reply", 5, ["a"]), ...groups("meeting", 10, ["a", null])]);
    expect(publishedStats(tally)).toBeNull();
  });

  it("publishes nothing below the threshold on every figure", () => {
    expect(publishedStats(tallyActivity(groups("reply", 1, ["a", "b", "c", "d"])))).toBeNull();
    expect(publishedStats(tallyActivity([]))).toBeNull();
  });
});

describe("investorActivity", () => {
  it("shows stored floors as bands and leaves the rest out", () => {
    expect(investorActivity({ intros: 25, replies: 10, meetings: 5, passes: 0, investments: 0 })).toEqual({
      intros: { min: 25, max: null },
      replies: { min: 10, max: 24 },
      meetings: { min: 5, max: 9 },
      passes: null,
      investments: null,
    });
  });

  it("bands any stored value again, so an exact count never shows", () => {
    expect(investorActivity({ intros: 17, replies: 3, meetings: 0, passes: 0, investments: 0 })).toMatchObject({
      intros: { min: 10, max: 24 },
      replies: null,
    });
  });
});
