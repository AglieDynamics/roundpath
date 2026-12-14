import { describe, expect, it } from "vitest";
import {
  BASE_RATE_PRIOR_CONTACTS,
  DEFAULT_REPLY_RATE,
  addDays,
  baseReplyRate,
  betaPrior,
  evidenceConfidence,
  matchScoreBucket,
  meetsEvidenceThreshold,
  nextRollupAt,
  outcomeDay,
  posteriorMean,
} from "./model";

describe("meetsEvidenceThreshold", () => {
  it("needs at least 5 outcomes from at least 3 parties", () => {
    expect(meetsEvidenceThreshold({ outcomes: 5, parties: 3 })).toBe(true);
    expect(meetsEvidenceThreshold({ outcomes: 4, parties: 3 })).toBe(false);
    expect(meetsEvidenceThreshold({ outcomes: 50, parties: 2 })).toBe(false);
    expect(meetsEvidenceThreshold({ outcomes: 0, parties: 0 })).toBe(false);
  });
});

describe("baseReplyRate", () => {
  it("starts at the default rate", () => {
    expect(baseReplyRate(0, 0)).toBe(DEFAULT_REPLY_RATE);
  });

  it("moves towards the observed rate as contacts add up", () => {
    // (50 + 0.3 × 50) / (100 + 50)
    expect(baseReplyRate(50, 100)).toBeCloseTo(65 / 150);
    expect(baseReplyRate(5000, 10_000)).toBeCloseTo(0.5, 2);
  });

  it("never reaches 0 or 1", () => {
    expect(baseReplyRate(0, 10_000)).toBeGreaterThan(0);
    expect(baseReplyRate(10_000, 10_000)).toBeLessThan(1);
    expect(BASE_RATE_PRIOR_CONTACTS).toBeGreaterThan(0);
  });
});

describe("Beta smoothing", () => {
  it("builds a prior with the given mean and weight", () => {
    const prior = betaPrior(0.25, 8);
    expect(prior.alpha).toBeCloseTo(2);
    expect(prior.beta).toBeCloseTo(6);
  });

  it("returns the prior mean without evidence and moves with it", () => {
    const prior = betaPrior(0.3, 8);
    expect(posteriorMean(prior, 0, 0)).toBeCloseTo(0.3);
    expect(posteriorMean(prior, 5, 5)).toBeCloseTo(7.4 / 13);
    expect(posteriorMean(prior, 0, 5)).toBeCloseTo(2.4 / 13);
  });

  it("grows confidence with evidence, from 0 towards 1", () => {
    expect(evidenceConfidence(0, 8)).toBe(0);
    expect(evidenceConfidence(8, 8)).toBe(0.5);
    expect(evidenceConfidence(992, 8)).toBeCloseTo(0.992);
  });
});

describe("matchScoreBucket", () => {
  it("stores scores in buckets of ten", () => {
    expect(matchScoreBucket(73)).toBe(70);
    expect(matchScoreBucket(70)).toBe(70);
    expect(matchScoreBucket(9)).toBe(0);
    expect(matchScoreBucket(100)).toBe(100);
  });

  it("clamps and keeps missing scores missing", () => {
    expect(matchScoreBucket(140)).toBe(100);
    expect(matchScoreBucket(-5)).toBe(0);
    expect(matchScoreBucket(null)).toBeNull();
    expect(matchScoreBucket(Number.NaN)).toBeNull();
  });
});

describe("dates", () => {
  it("dates outcomes to the UTC day", () => {
    expect(outcomeDay(new Date("2026-12-14T23:59:59.999Z")).toISOString()).toBe("2026-12-14T00:00:00.000Z");
    expect(outcomeDay(new Date("2026-12-15T00:00:00.000Z")).toISOString()).toBe("2026-12-15T00:00:00.000Z");
  });

  it("adds and subtracts days", () => {
    expect(addDays(new Date("2026-12-01T10:00:00Z"), 30).toISOString()).toBe("2026-12-31T10:00:00.000Z");
    expect(addDays(new Date("2026-12-01T10:00:00Z"), -1).toISOString()).toBe("2026-11-30T10:00:00.000Z");
  });
});

describe("nextRollupAt", () => {
  const now = new Date("2026-12-14T12:00:00Z");

  it("runs the first rollup now", () => {
    expect(nextRollupAt(null, now)).toBe(now);
  });

  it("runs at most once per UTC day, at the start of the day after the last run", () => {
    expect(nextRollupAt(new Date("2026-12-14T00:03:00Z"), now).toISOString()).toBe("2026-12-15T00:00:00.000Z");
    expect(nextRollupAt(new Date("2026-12-14T23:59:00Z"), now).toISOString()).toBe("2026-12-15T00:00:00.000Z");
  });

  it("is already due when the last run was on an earlier day", () => {
    expect(nextRollupAt(new Date("2026-12-10T09:05:00Z"), now).getTime()).toBeLessThan(now.getTime());
  });
});
