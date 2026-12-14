import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { cashFlows, positions, vehicles } from "@/db/schema";
import type { VehicleKind } from "./positions-rules";

export type VehicleRow = {
  id: string;
  name: string;
  kind: VehicleKind;
  currency: string;
  vintage: number | null;
  targetSize: number | null;
  managementFeePct: number | null;
  carryPct: number | null;
  hurdlePct: number | null;
  /** Positions held through it, converted ones included. */
  positions: number;
  ledgerEntries: number;
};

/** The workspace's vehicles, oldest first, with how many positions and ledger entries each has. */
export async function listVehicles(workspaceId: string): Promise<VehicleRow[]> {
  const db = getDb();
  // `$count` qualifies the correlated columns; a raw `sql` subquery in a single-table select
  // renders them unqualified, so `vehicle_id = id` compared each row with itself.
  return db
    .select({
      id: vehicles.id,
      name: vehicles.name,
      kind: vehicles.kind,
      currency: vehicles.currency,
      vintage: vehicles.vintage,
      targetSize: vehicles.targetSize,
      managementFeePct: vehicles.managementFeePct,
      carryPct: vehicles.carryPct,
      hurdlePct: vehicles.hurdlePct,
      positions: db.$count(positions, eq(positions.vehicleId, vehicles.id)),
      ledgerEntries: db.$count(cashFlows, eq(cashFlows.vehicleId, vehicles.id)),
    })
    .from(vehicles)
    .where(eq(vehicles.workspaceId, workspaceId))
    .orderBy(asc(vehicles.createdAt), asc(vehicles.name));
}

/** One of the workspace's vehicles, or null when the id isn't theirs. */
export async function findVehicle(
  workspaceId: string,
  vehicleId: string,
): Promise<{ id: string; name: string; currency: string } | null> {
  const [row] = await getDb()
    .select({ id: vehicles.id, name: vehicles.name, currency: vehicles.currency })
    .from(vehicles)
    .where(and(eq(vehicles.id, vehicleId), eq(vehicles.workspaceId, workspaceId)))
    .limit(1);
  return row ?? null;
}
