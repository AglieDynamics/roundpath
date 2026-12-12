/**
 * Codes, labels and small rules for vehicles, positions and marks. Pure: safe for client,
 * server and tests. The code lists mirror the Postgres enums in `src/db/schema/enums.ts`.
 */

export const INSTRUMENTS = ["equity", "safe", "convertible", "token", "other"] as const;
export type Instrument = (typeof INSTRUMENTS)[number];
export const INSTRUMENT_LABEL: Record<Instrument, string> = {
  equity: "Equity",
  safe: "SAFE",
  convertible: "Convertible note",
  token: "Token",
  other: "Other",
};

export const CONVERTIBLE_INSTRUMENTS = ["safe", "convertible"] as const;
export type ConvertibleInstrument = (typeof CONVERTIBLE_INSTRUMENTS)[number];
export function isConvertible(instrument: Instrument): instrument is ConvertibleInstrument {
  return instrument === "safe" || instrument === "convertible";
}

export const POSITION_STATUSES = ["active", "converted", "exited", "written_off"] as const;
export type PositionStatus = (typeof POSITION_STATUSES)[number];
export const POSITION_STATUS_LABEL: Record<PositionStatus, string> = {
  active: "Active",
  converted: "Converted",
  exited: "Exited",
  written_off: "Written off",
};

export const MARK_METHODS = ["cost", "last_priced_round", "revenue_multiple", "written_down", "exited", "other"] as const;
export type MarkMethod = (typeof MARK_METHODS)[number];
export const MARK_METHOD_LABEL: Record<MarkMethod, string> = {
  cost: "At cost",
  last_priced_round: "Last priced round",
  revenue_multiple: "Revenue multiple",
  written_down: "Written down",
  exited: "Exited",
  other: "Other",
};
/** Methods a person picks when adding a mark; "exited" is recorded by the exit action. */
export const MANUAL_MARK_METHODS = ["cost", "last_priced_round", "revenue_multiple", "written_down", "other"] as const;

export const VEHICLE_KINDS = ["fund", "spv", "syndicate", "personal"] as const;
export type VehicleKind = (typeof VEHICLE_KINDS)[number];
export const VEHICLE_KIND_LABEL: Record<VehicleKind, string> = {
  fund: "Fund",
  spv: "SPV",
  syndicate: "Syndicate",
  personal: "Personal book",
};

/**
 * Positions that count toward the plan's limit. A converted SAFE or note is replaced by its
 * equity position, so converting never uses up a slot.
 */
export function positionsCounted(statuses: readonly PositionStatus[]): number {
  return statuses.filter((s) => s !== "converted").length;
}

export function positionLimitReached(counted: number, limit: number): boolean {
  return counted >= limit;
}

/**
 * The mark in force on `onOrBefore` (or the latest overall): the latest date wins, and on
 * the same date the one recorded last wins. `marks` must be in the order they were recorded.
 */
export function markInForce<T extends { markedOn: string }>(marks: readonly T[], onOrBefore?: string): T | null {
  let found: T | null = null;
  for (const mark of marks) {
    if (onOrBefore != null && mark.markedOn > onOrBefore) continue;
    if (!found || mark.markedOn >= found.markedOn) found = mark;
  }
  return found;
}

/** Value ÷ cost, or null without a cost. */
export function multipleOnCost(value: number, cost: number): number | null {
  return cost > 0 ? value / cost : null;
}
