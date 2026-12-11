import { describe, expect, it } from "vitest";
import { daysFromToday, duration, money, multiple, parseAmount, percent, toDate } from "./format";

describe("money", () => {
  it("abbreviates large amounts", () => {
    expect(money(1_500_000)).toBe("€1.5M");
    expect(money(250_000, "USD")).toBe("$250K");
    expect(money(2_340_000_000, "GBP")).toBe("£2.34B");
  });
  it("keeps small amounts whole", () => {
    expect(money(980)).toBe("€980");
    expect(money(9_999)).toBe("€9,999");
  });
  it("handles negatives and missing values", () => {
    expect(money(-1_200_000)).toBe("-€1.2M");
    expect(money(null)).toBe("–");
    expect(money(Number.NaN)).toBe("–");
  });
});

describe("parseAmount", () => {
  it("reads typed amounts with separators and suffixes", () => {
    expect(parseAmount("1,500,000")).toBe(1_500_000);
    expect(parseAmount("1.5m")).toBe(1_500_000);
    expect(parseAmount("250k")).toBe(250_000);
    expect(parseAmount("€ 40 000")).toBe(40_000);
  });
  it("rejects anything that is not a number", () => {
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
    expect(parseAmount(undefined)).toBeNull();
  });
});

describe("percent and multiple", () => {
  it("formats ratios and percents", () => {
    expect(percent(0.1234, { ratio: true })).toBe("12.3%");
    expect(percent(12.5)).toBe("12.5%");
    expect(multiple(1.8449)).toBe("1.84×");
  });
});

describe("dates", () => {
  it("reads YYYY-MM-DD as a local calendar date, not UTC", () => {
    const d = toDate("2026-12-10");
    expect(d?.getFullYear()).toBe(2026);
    expect(d?.getMonth()).toBe(11);
    expect(d?.getDate()).toBe(10);
  });
  it("counts whole days from today", () => {
    const now = new Date(2026, 11, 10, 18, 30);
    expect(daysFromToday("2026-12-10", now)).toBe(0);
    expect(daysFromToday("2026-12-24", now)).toBe(14);
    expect(daysFromToday("2026-11-26", now)).toBe(-14);
  });
  it("formats reading time", () => {
    expect(duration(45_000)).toBe("45s");
    expect(duration(397_000)).toBe("6m 37s");
  });
});
