/**
 * Amounts and currency conversion for holdings. A position's cost and marks are in the
 * position's currency; an FX rate converts one unit of that currency into the vehicle's
 * currency as of the rate's FX date. Pure: safe for client, server and tests.
 */

/** Decimal places Postgres keeps for amounts (`numeric(20, 4)`). */
export const AMOUNT_SCALE = 4;

/** Largest amount the database column holds, with headroom for sums. */
export const AMOUNT_MAX = 1e15;

/** Largest FX rate a person can type: anything above is a typo, not a currency. */
export const FX_RATE_MAX = 1_000_000;

/**
 * Rounds half away from zero to `scale` decimals. `toPrecision(15)` first removes binary
 * noise, so 1.005 rounds to 1.01 rather than 1.00.
 */
export function roundAmount(value: number, scale = AMOUNT_SCALE): number {
  if (!Number.isFinite(value)) return value;
  const factor = 10 ** scale;
  const shifted = Number((Math.abs(value) * factor).toPrecision(15));
  const rounded = Math.round(shifted) / factor;
  return value < 0 ? -rounded : rounded;
}

/** Converts an amount in the position's currency into the vehicle's currency. */
export function toVehicleCurrency(amount: number, fxRate: number): number {
  return roundAmount(amount * fxRate);
}

/** Positions in the vehicle's own currency carry a rate of exactly 1 and need no FX date. */
export function needsFx(positionCurrency: string, vehicleCurrency: string): boolean {
  return positionCurrency !== vehicleCurrency;
}

/** "1.0842" style label for a rate, up to six decimals. */
export function fxRateLabel(rate: number): string {
  return rate.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
}
