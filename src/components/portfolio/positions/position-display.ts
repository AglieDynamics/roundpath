import type { Tone } from "@/components/ui/Layout";
import { toVehicleCurrency } from "@/lib/portfolio/fx";
import type { PositionRow } from "@/lib/portfolio/positions";
import { markInForce, multipleOnCost, type PositionStatus } from "@/lib/portfolio/positions-rules";

export const STATUS_TONE: Record<PositionStatus, Tone> = {
  active: "ok",
  converted: "accent",
  exited: "neutral",
  written_off: "danger",
};

/** The latest mark and what it means for an active position: value and multiple on cost, in the vehicle currency. */
export function positionValuation(position: PositionRow) {
  const mark = markInForce(position.marks);
  const cost = toVehicleCurrency(position.cost, position.fxRate);
  const value = mark ? toVehicleCurrency(mark.value, mark.fxRate) : cost;
  return {
    mark,
    cost,
    value,
    multiple: position.status === "active" ? multipleOnCost(value, cost) : null,
  };
}
