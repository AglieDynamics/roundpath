/**
 * LP capital accounts: what each LP committed, was called for, paid in and received back,
 * and their share of the vehicle's net asset value. Pure and clock-free (callers pass the
 * as-of date), so it runs anywhere and is fully tested. Records only: RoundPath never holds
 * or moves money.
 *
 * Method (shown beside every capital account):
 * - A capital call is outstanding (status "called") from its call date until it is marked
 *   received (status "settled") on the date received, which can't be before the call date.
 *   It counts as called from its call date either way.
 * - Called = calls made on or before the as-of date, received or not.
 * - Paid in = calls received on or before the as-of date. Outstanding = called − paid in.
 * - Unfunded = commitment − called.
 * - Distributed = distributions paid on or before the as-of date (status "settled");
 *   declared distributions (status "scheduled") are listed but not counted until paid.
 * - NAV share: the vehicle's net asset value (from the Fund page) allocated pro rata to
 *   paid-in capital as of the same date. With no paid-in capital yet, nothing is allocated.
 * - LP DPI = distributed ÷ paid in; LP TVPI = (distributed + NAV share) ÷ paid in.
 * - Amounts are split in cents with the largest-remainder method, so the parts always add
 *   up exactly to the total being split.
 */
import type { CashFlowStatus } from "@/lib/portfolio/cash-flows-rules";
import { roundAmount } from "@/lib/portfolio/fx";

export const LP_FLOW_KINDS = ["capital_call", "distribution"] as const;
export type LpFlowKind = (typeof LP_FLOW_KINDS)[number];

export function isLpFlowKind(kind: string): kind is LpFlowKind {
  return (LP_FLOW_KINDS as readonly string[]).includes(kind);
}

/** The status an LP flow is recorded with until it is marked received or paid. */
export const PENDING_STATUS: Record<LpFlowKind, CashFlowStatus> = { capital_call: "called", distribution: "scheduled" };

export type LpFlow = {
  kind: LpFlowKind;
  status: CashFlowStatus;
  /** Positive, in the vehicle currency. */
  amount: number;
  /** Call or distribution date while pending; the date received or paid once settled. */
  flowDate: string;
  /** Capital calls: the call date, kept when the call is received. Null for distributions and older rows. */
  calledOn: string | null;
  dueDate: string | null;
};

export type CapitalAccount = {
  commitment: number;
  called: number;
  paidIn: number;
  outstanding: number;
  unfunded: number;
  distributed: number;
  /** Distributions declared and not yet paid. */
  declared: number;
};

function sum(values: readonly number[]): number {
  return roundAmount(values.reduce((a, b) => a + b, 0));
}

/** The date from which a call counts as called: its call date, or its ledger date for a row recorded without one. */
export function calledOn(flow: LpFlow): string {
  return flow.calledOn ?? flow.flowDate;
}

function isCall(flow: LpFlow): boolean {
  return flow.kind === "capital_call" && flow.status !== "scheduled";
}

/** One LP's capital account in one vehicle, as of `asOf` (YYYY-MM-DD). */
export function capitalAccount(commitment: number, flows: readonly LpFlow[], asOf: string): CapitalAccount {
  const calls = flows.filter((f) => isCall(f) && calledOn(f) <= asOf);
  const called = sum(calls.map((f) => f.amount));
  const paidIn = sum(calls.filter((f) => f.status === "settled" && f.flowDate <= asOf).map((f) => f.amount));
  const distributions = flows.filter((f) => f.kind === "distribution");
  return {
    commitment,
    called,
    paidIn,
    outstanding: roundAmount(called - paidIn),
    unfunded: roundAmount(commitment - called),
    distributed: sum(distributions.filter((f) => f.status === "settled" && f.flowDate <= asOf).map((f) => f.amount)),
    declared: sum(distributions.filter((f) => f.status !== "settled" && f.flowDate <= asOf).map((f) => f.amount)),
  };
}

/** Called and distributed within a period (both ends inclusive), by the same rules as the capital account. */
export function periodActivity(flows: readonly LpFlow[], start: string, end: string): { called: number; distributed: number } {
  const within = (d: string) => d >= start && d <= end;
  return {
    called: sum(flows.filter((f) => isCall(f) && within(calledOn(f))).map((f) => f.amount)),
    distributed: sum(flows.filter((f) => f.kind === "distribution" && f.status === "settled" && within(f.flowDate)).map((f) => f.amount)),
  };
}

/** Adds capital accounts together, e.g. every LP in a vehicle. */
export function totalAccounts(accounts: readonly CapitalAccount[]): CapitalAccount {
  const total = (pick: (a: CapitalAccount) => number) => sum(accounts.map(pick));
  return {
    commitment: total((a) => a.commitment),
    called: total((a) => a.called),
    paidIn: total((a) => a.paidIn),
    outstanding: total((a) => a.outstanding),
    unfunded: total((a) => a.unfunded),
    distributed: total((a) => a.distributed),
    declared: total((a) => a.declared),
  };
}

// ---------- splitting amounts ----------

/** A non-negative decimal as an integer count of 10^-decimals units, exactly (no float drift). */
function toUnits(value: number, decimals: number): bigint {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`Cannot split a negative or non-finite amount: ${value}`);
  return BigInt(value.toFixed(decimals).replace(".", ""));
}

/** BigInt literals need ES2020 output; the project targets lower. */
const ZERO = BigInt(0);
const ONE = BigInt(1);

const CENT_DECIMALS = 2;
const WEIGHT_DECIMALS = 4;

export type Weight = { id: string; weight: number };
export type Allocation = { id: string; amount: number };

/**
 * Splits `total` across `weights` pro rata, in cents, with the largest-remainder method:
 * everyone gets the floor of their exact share, and the cents left over go one each to the
 * largest remainders (ties to the earlier entry). The parts always add up to the total
 * rounded to cents. Null when every weight is zero.
 */
export function allocateProRata(total: number, weights: readonly Weight[]): Allocation[] | null {
  const cents = toUnits(total, CENT_DECIMALS);
  const units = weights.map((w) => toUnits(w.weight, WEIGHT_DECIMALS));
  const whole = units.reduce((a, b) => a + b, ZERO);
  if (whole === ZERO) return null;

  const parts = units.map((u, index) => ({ index, base: (cents * u) / whole, remainder: (cents * u) % whole }));
  let left = cents - parts.reduce((a, p) => a + p.base, ZERO);
  const order = [...parts].sort((a, b) => (a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1));
  const extra = new Set<number>();
  for (const part of order) {
    if (left === ZERO) break;
    extra.add(part.index);
    left -= ONE;
  }
  return parts.map((p) => ({
    id: weights[p.index]!.id,
    amount: Number(p.base + (extra.has(p.index) ? ONE : ZERO)) / 100,
  }));
}

/** Sum of amounts in exact cents, for checking that edited per-LP amounts match a total. */
export function totalCents(amounts: readonly number[]): number {
  return Number(amounts.reduce((a, v) => a + toUnits(v, CENT_DECIMALS), ZERO)) / 100;
}

// ---------- NAV share ----------

export type NavShare = {
  /** This LP's part of the vehicle NAV, in the vehicle currency. */
  navShare: number;
  /** This LP's paid-in capital ÷ all LPs' paid-in capital, as a ratio (0.25 = 25%). */
  ratio: number;
};

/**
 * Allocates the vehicle's NAV pro rata to paid-in capital. Null when no LP has paid in
 * anything yet, since there is then no basis to allocate on.
 */
export function allocateNav(nav: number, paidIn: readonly { id: string; paidIn: number }[]): Map<string, NavShare> | null {
  const whole = sum(paidIn.map((p) => p.paidIn));
  if (whole <= 0) return null;
  const parts = allocateProRata(Math.max(0, nav), paidIn.map((p) => ({ id: p.id, weight: p.paidIn })));
  if (!parts) return null;
  const byId = new Map(paidIn.map((p) => [p.id, p.paidIn]));
  return new Map(parts.map((part) => [part.id, { navShare: part.amount, ratio: (byId.get(part.id) ?? 0) / whole }]));
}

export type LpMultiples = { dpi: number | null; tvpi: number | null };

/** The LP's own DPI and TVPI from their capital account and NAV share. */
export function lpMultiples(account: Pick<CapitalAccount, "paidIn" | "distributed">, navShare: number | null): LpMultiples {
  if (account.paidIn <= 0) return { dpi: null, tvpi: null };
  return {
    dpi: account.distributed / account.paidIn,
    tvpi: navShare == null ? null : (account.distributed + navShare) / account.paidIn,
  };
}

/** Commitments made on or before `asOf`: an LP who committed later isn't in that date's figures or reports. */
export function committedBy<T extends { committedOn: string }>(commitments: readonly T[], asOf: string): T[] {
  return commitments.filter((c) => c.committedOn <= asOf);
}

/** A new call may not take an LP past their commitment: the most that can still be called. */
export function callableAmount(account: Pick<CapitalAccount, "commitment" | "called">): number {
  return Math.max(0, roundAmount(account.commitment - account.called));
}
