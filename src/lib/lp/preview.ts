import "server-only";
import { listVehicles } from "@/lib/portfolio/vehicles";
import type { WorkspaceContext } from "@/lib/session";
import { defaultPeriod } from "./periods";
import { loadPeriodFigures } from "./reports";
import { DEFAULT_TEMPLATES, renderTemplate, toBlocks, type Block } from "./template";

export type LpPreview =
  | { kind: "letter"; vehicleName: string; periodLabel: string; blocks: Block[]; vehicles: string[] }
  | { kind: "none" };

/**
 * What LP reporting would make of the workspace's own data, for the soft wall: the default
 * quarterly letter for its first vehicle and last full quarter, filled with its real figures.
 */
export async function loadLpPreview(ctx: Pick<WorkspaceContext, "workspace">, today: string): Promise<LpPreview> {
  const vehicles = await listVehicles(ctx.workspace.id);
  const first = vehicles[0];
  if (!first) return { kind: "none" };
  const period = defaultPeriod(today);
  const figures = await loadPeriodFigures(ctx, first.id, period, today);
  if (!figures) return { kind: "none" };
  const { text } = renderTemplate("quarterly_letter", DEFAULT_TEMPLATES.quarterly_letter, figures.built.letter);
  return { kind: "letter", vehicleName: first.name, periodLabel: period.label, blocks: toBlocks(text), vehicles: vehicles.map((v) => v.name) };
}
