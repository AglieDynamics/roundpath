/**
 * SAFE and convertible note conversion on a priced round, by the standard cap-or-discount
 * rule. Pure: safe for client, server and tests.
 *
 * Method:
 * - Round price: the price per share the new investors pay, or pre-money valuation ÷
 *   pre-money fully diluted shares.
 * - Cap price: valuation cap ÷ pre-money fully diluted shares (pre-money ÷ round price),
 *   which is round price × cap ÷ pre-money.
 * - Discount price: round price × (1 − discount).
 * - The instrument converts at the lowest of the three prices it qualifies for.
 * - A note converts its principal plus simple interest (actual/365) to the conversion date;
 *   a SAFE converts its purchase amount.
 * - Shares are rounded down to whole shares. Ownership is shares ÷ post-money fully diluted
 *   shares, where post-money = pre-money + new money, at the round price.
 */
import { daysBetween } from "./metrics-calendar";
import { roundAmount } from "./fx";

export type ConvertibleInstrument = "safe" | "convertible";

export type ConvertibleTerms = {
  instrument: ConvertibleInstrument;
  /** Purchase amount or note principal, in the position's currency. */
  principal: number;
  valuationCap: number | null;
  /** 20 means a 20% discount. */
  discountPct: number | null;
  /** Annual simple interest for notes, 8 means 8%. Ignored for SAFEs. */
  interestPct: number | null;
  /** YYYY-MM-DD */
  investedOn: string;
};

export type RoundPrice = { basis: "price"; pricePerShare: number } | { basis: "shares"; preMoneyShares: number };

export type PricedRound = {
  /** YYYY-MM-DD the round closed and the instrument converted. */
  convertedOn: string;
  preMoneyValuation: number;
  /** New money raised in the round, not counting converting instruments. */
  newMoney: number;
  price: RoundPrice;
};

export type ConversionBasis = "cap" | "discount" | "round";

export type Conversion = {
  roundPrice: number;
  capPrice: number | null;
  discountPrice: number | null;
  conversionPrice: number;
  basis: ConversionBasis;
  accruedInterest: number;
  convertingAmount: number;
  shares: number;
  postMoneyValuation: number;
  postMoneyShares: number;
  /** Percent units: 12.5 means 12.5%. */
  ownershipPct: number;
  /** Shares × round price: the new equity position's first mark. */
  valueAtRoundPrice: number;
};

export type ConversionOutcome = { ok: true; conversion: Conversion } | { ok: false; error: string };

export const CONVERSION_BASIS_LABEL: Record<ConversionBasis, string> = {
  cap: "Valuation cap",
  discount: "Discount",
  round: "Round price",
};

function positive(value: number | null): value is number {
  return value != null && Number.isFinite(value) && value > 0;
}

export function convertAtPricedRound(terms: ConvertibleTerms, round: PricedRound): ConversionOutcome {
  if (!positive(terms.principal)) return { ok: false, error: "The position has no cost to convert." };
  if (!positive(round.preMoneyValuation)) return { ok: false, error: "Enter the pre-money valuation." };
  if (!Number.isFinite(round.newMoney) || round.newMoney < 0) return { ok: false, error: "Enter the new money raised." };
  const days = daysBetween(terms.investedOn, round.convertedOn);
  if (days == null) return { ok: false, error: "Enter the conversion date." };
  if (days < 0) return { ok: false, error: "The round can’t close before the position was bought." };

  const roundPrice =
    round.price.basis === "price" ? round.price.pricePerShare : round.preMoneyValuation / round.price.preMoneyShares;
  if (!positive(roundPrice)) {
    return { ok: false, error: round.price.basis === "price" ? "Enter the price per share." : "Enter the pre-money shares." };
  }

  const capPrice = positive(terms.valuationCap) ? (roundPrice * terms.valuationCap) / round.preMoneyValuation : null;
  const discount = terms.discountPct != null && terms.discountPct > 0 ? Math.min(terms.discountPct, 99.99) : null;
  const discountPrice = discount != null ? roundPrice * (1 - discount / 100) : null;

  let basis: ConversionBasis = "round";
  let conversionPrice = roundPrice;
  if (capPrice != null && capPrice < conversionPrice) {
    basis = "cap";
    conversionPrice = capPrice;
  }
  if (discountPrice != null && discountPrice < conversionPrice) {
    basis = "discount";
    conversionPrice = discountPrice;
  }

  const rate = terms.instrument === "convertible" && terms.interestPct != null && terms.interestPct > 0 ? terms.interestPct : 0;
  const accruedInterest = roundAmount((terms.principal * (rate / 100) * days) / 365);
  const convertingAmount = roundAmount(terms.principal + accruedInterest);
  // Tiny tolerance so 1,000 ÷ 0.1 doesn't floor to 9,999 on binary noise.
  const shares = Math.floor(convertingAmount / conversionPrice + 1e-9);
  const postMoneyValuation = round.preMoneyValuation + round.newMoney;
  const postMoneyShares = postMoneyValuation / roundPrice;

  return {
    ok: true,
    conversion: {
      roundPrice,
      capPrice,
      discountPrice,
      conversionPrice,
      basis,
      accruedInterest,
      convertingAmount,
      shares,
      postMoneyValuation,
      postMoneyShares,
      ownershipPct: roundAmount((shares / postMoneyShares) * 100),
      valueAtRoundPrice: roundAmount(shares * roundPrice),
    },
  };
}

/** A price per share with up to six decimals, e.g. €0.4875 or $1.25. */
export function sharePrice(value: number, currency: string): string {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  }).format(value);
}
