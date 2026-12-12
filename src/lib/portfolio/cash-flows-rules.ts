/**
 * Vehicle cash flow ledger kinds. Records only: RoundPath never holds or moves money.
 * Pure: safe for client, server and tests. Mirrors the `cash_flow_kind` enum.
 */

export const CASH_FLOW_KINDS = ["capital_call", "distribution", "investment", "proceeds", "management_fee", "expense"] as const;
export type CashFlowKind = (typeof CASH_FLOW_KINDS)[number];

/** Vehicle-level kinds recorded in the fund ledger here. LP calls and distributions live with LP reporting. */
export const LEDGER_KINDS = ["investment", "proceeds", "management_fee", "expense"] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

export function isLedgerKind(kind: CashFlowKind): kind is LedgerKind {
  return (LEDGER_KINDS as readonly string[]).includes(kind);
}

/** Kinds that can point at a position. */
export function linksToPosition(kind: LedgerKind): boolean {
  return kind === "investment" || kind === "proceeds";
}

export const CASH_FLOW_KIND_LABEL: Record<CashFlowKind, string> = {
  capital_call: "LP capital call",
  distribution: "LP distribution",
  investment: "Investment",
  proceeds: "Proceeds",
  management_fee: "Management fee",
  expense: "Fund expense",
};

/** Direction from the vehicle's side: money it paid out, or money it received. */
export const CASH_FLOW_DIRECTION: Record<CashFlowKind, "in" | "out"> = {
  capital_call: "in",
  distribution: "out",
  investment: "out",
  proceeds: "in",
  management_fee: "out",
  expense: "out",
};

export const CASH_FLOW_STATUSES = ["scheduled", "called", "settled"] as const;
export type CashFlowStatus = (typeof CASH_FLOW_STATUSES)[number];
export const CASH_FLOW_STATUS_LABEL: Record<CashFlowStatus, string> = {
  scheduled: "Scheduled",
  called: "Called",
  settled: "Settled",
};

/** Signed amount from the vehicle's side: outflows negative, inflows positive. */
export function signedAmount(kind: CashFlowKind, amount: number): number {
  return CASH_FLOW_DIRECTION[kind] === "out" ? -amount : amount;
}
