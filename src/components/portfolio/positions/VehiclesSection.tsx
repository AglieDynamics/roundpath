import type { ReactNode } from "react";
import { Pill } from "@/components/ui/Layout";
import { integer, money, percent } from "@/lib/format";
import { VEHICLE_KIND_LABEL } from "@/lib/portfolio/positions-rules";
import type { VehicleRow } from "@/lib/portfolio/vehicles";
import { DialogButton } from "./DialogButton";
import { EditVehicleButton, NewVehicleButton } from "./VehicleForm";
import s from "./holdings.module.css";

/**
 * The workspace's funds, SPVs, syndicates and personal books. Investor Pro holds one; adding
 * another opens the Investor Fund soft wall (`multiVehicleWall`) instead of the form.
 */
export function VehiclesSection({
  slug,
  vehicles,
  canEdit,
  multiVehicleWall,
}: {
  slug: string;
  vehicles: VehicleRow[];
  canEdit: boolean;
  /** Set when the plan holds one vehicle: shown instead of the form for a second one. */
  multiVehicleWall: ReactNode | null;
}) {
  const add =
    multiVehicleWall && vehicles.length > 0 ? (
      <DialogButton label="New vehicle" title="More funds and vehicles" disabled={!canEdit}>
        {multiVehicleWall}
      </DialogButton>
    ) : (
      <NewVehicleButton slug={slug} disabled={!canEdit} />
    );

  return (
    <section id="vehicles" className={s.section} aria-labelledby="vehicles-title">
      <div className={s.sectionHead}>
        <div>
          <h2 id="vehicles-title">Vehicles</h2>
          <p>Each position is held through a vehicle. Fund metrics are computed per vehicle, in its currency.</p>
        </div>
        {add}
      </div>
      <VehicleCards vehicles={vehicles} edit={{ slug, canEdit }} />
    </section>
  );
}

/** One card per vehicle with its terms; `edit` adds the Edit button. */
export function VehicleCards({ vehicles, edit }: { vehicles: VehicleRow[]; edit?: { slug: string; canEdit: boolean } }) {
  return (
    <ul className={s.vehicles}>
      {vehicles.map((v) => (
        <li key={v.id} className={s.vehicle}>
          <div className={s.vehicleTop}>
            <div>
              <h3>{v.name}</h3>
              <span className={s.sub}>
                {VEHICLE_KIND_LABEL[v.kind]} · {v.currency}
                {v.vintage ? ` · ${v.vintage} vintage` : ""}
              </span>
            </div>
            {edit ? (
              <EditVehicleButton
                slug={edit.slug}
                disabled={!edit.canEdit}
                vehicle={{
                  id: v.id,
                  name: v.name,
                  kind: v.kind,
                  currency: v.currency,
                  vintage: v.vintage,
                  targetSize: v.targetSize,
                  managementFeePct: v.managementFeePct,
                  carryPct: v.carryPct,
                  hurdlePct: v.hurdlePct,
                  inUse: v.positions > 0 || v.ledgerEntries > 0,
                }}
              />
            ) : null}
          </div>
          <div className={s.choice}>
            <Pill>
              {integer(v.positions)} {v.positions === 1 ? "position" : "positions"}
            </Pill>
            {v.targetSize != null ? <Pill>{money(v.targetSize, v.currency)} target</Pill> : null}
            {v.managementFeePct != null ? <Pill>{percent(v.managementFeePct)} fee</Pill> : null}
            {v.carryPct != null ? <Pill>{percent(v.carryPct, { digits: 0 })} carry</Pill> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
