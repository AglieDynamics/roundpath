import { describe, expect, it } from "vitest";
import { convertAtPricedRound, sharePrice, type ConvertibleTerms, type PricedRound } from "./conversion";

const safe: ConvertibleTerms = {
  instrument: "safe",
  principal: 500_000,
  valuationCap: 5_000_000,
  discountPct: 20,
  interestPct: null,
  investedOn: "2024-03-01",
};

const round: PricedRound = {
  convertedOn: "2025-06-30",
  preMoneyValuation: 10_000_000,
  newMoney: 3_000_000,
  price: { basis: "price", pricePerShare: 1 },
};

describe("convertAtPricedRound", () => {
  it("converts at the cap when the cap gives the lower price", () => {
    const outcome = convertAtPricedRound(safe, round);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.conversion).toMatchObject({
      roundPrice: 1,
      capPrice: 0.5,
      discountPrice: 0.8,
      conversionPrice: 0.5,
      basis: "cap",
      accruedInterest: 0,
      convertingAmount: 500_000,
      shares: 1_000_000,
      postMoneyValuation: 13_000_000,
      postMoneyShares: 13_000_000,
      valueAtRoundPrice: 1_000_000,
    });
    expect(outcome.conversion.ownershipPct).toBeCloseTo(7.6923, 4);
  });

  it("converts at the discount when it beats the cap", () => {
    const outcome = convertAtPricedRound({ ...safe, valuationCap: 20_000_000 }, round);
    expect(outcome.ok && outcome.conversion).toMatchObject({ basis: "discount", conversionPrice: 0.8, shares: 625_000 });
  });

  it("converts at the round price with neither cap nor discount", () => {
    const outcome = convertAtPricedRound({ ...safe, valuationCap: null, discountPct: null }, round);
    expect(outcome.ok && outcome.conversion).toMatchObject({ basis: "round", conversionPrice: 1, shares: 500_000 });
  });

  it("derives the round price from pre-money fully diluted shares", () => {
    const outcome = convertAtPricedRound(safe, { ...round, price: { basis: "shares", preMoneyShares: 4_000_000 } });
    expect(outcome.ok && outcome.conversion).toMatchObject({ roundPrice: 2.5, capPrice: 1.25, shares: 400_000 });
  });

  it("adds simple interest to a note's principal", () => {
    const note: ConvertibleTerms = {
      instrument: "convertible",
      principal: 100_000,
      valuationCap: null,
      discountPct: 20,
      interestPct: 8,
      investedOn: "2025-01-01",
    };
    const outcome = convertAtPricedRound(note, {
      ...round,
      convertedOn: "2026-01-01",
      price: { basis: "price", pricePerShare: 2 },
    });
    expect(outcome.ok && outcome.conversion).toMatchObject({
      accruedInterest: 8_000,
      convertingAmount: 108_000,
      conversionPrice: 1.6,
      shares: 67_500,
    });
  });

  it("ignores interest on a SAFE", () => {
    const outcome = convertAtPricedRound({ ...safe, interestPct: 8 }, round);
    expect(outcome.ok && outcome.conversion.accruedInterest).toBe(0);
  });

  it("rounds down to whole shares", () => {
    const outcome = convertAtPricedRound(
      { ...safe, principal: 1_000, valuationCap: null, discountPct: null },
      { ...round, price: { basis: "price", pricePerShare: 3 } },
    );
    expect(outcome.ok && outcome.conversion.shares).toBe(333);
  });

  it("refuses rounds it can't price", () => {
    expect(convertAtPricedRound(safe, { ...round, preMoneyValuation: 0 })).toEqual({
      ok: false,
      error: "Enter the pre-money valuation.",
    });
    expect(convertAtPricedRound(safe, { ...round, price: { basis: "price", pricePerShare: 0 } }).ok).toBe(false);
    expect(convertAtPricedRound(safe, { ...round, price: { basis: "shares", preMoneyShares: 0 } }).ok).toBe(false);
    expect(convertAtPricedRound(safe, { ...round, newMoney: -1 }).ok).toBe(false);
    expect(convertAtPricedRound(safe, { ...round, convertedOn: "2024-01-01" })).toEqual({
      ok: false,
      error: "The round can’t close before the position was bought.",
    });
    expect(convertAtPricedRound({ ...safe, principal: 0 }, round).ok).toBe(false);
  });
});

describe("sharePrice", () => {
  it("keeps the precision share prices need", () => {
    expect(sharePrice(0.4875, "EUR")).toBe("€0.4875");
    expect(sharePrice(1.25, "USD")).toBe("US$1.25");
    expect(sharePrice(2, "GBP")).toBe("£2.00");
  });
});
