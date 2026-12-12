"use client";

import { SelectField } from "@/components/ui/Field";
import { useUrlTransition } from "@/components/site/UrlTransition";
import { INSTRUMENTS, INSTRUMENT_LABEL, POSITION_STATUSES, POSITION_STATUS_LABEL } from "@/lib/portfolio/positions-rules";
import s from "./holdings.module.css";

export type PositionFilterValues = { vehicle: string; status: string; instrument: string };

/** Filters live in the URL, so a filtered view can be bookmarked or shared with the team. */
export function PositionFilters({
  path,
  vehicles,
  current,
  shown,
  total,
}: {
  path: string;
  vehicles: { id: string; name: string }[];
  current: PositionFilterValues;
  shown: number;
  total: number;
}) {
  const { replace } = useUrlTransition();
  const apply = (patch: Partial<PositionFilterValues>) => {
    const next = { ...current, ...patch };
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(next)) if (value) query.set(key, value);
    const qs = query.toString();
    replace(qs ? `${path}?${qs}` : path);
  };
  const key = `${current.vehicle}|${current.status}|${current.instrument}`;

  return (
    <div className={s.filters} key={key} role="search" aria-label="Filter positions">
      {vehicles.length > 1 ? (
        <SelectField
          label="Vehicle"
          name="vehicle"
          defaultValue={current.vehicle}
          onChange={(e) => apply({ vehicle: e.currentTarget.value })}
          options={[{ value: "", label: "All vehicles" }, ...vehicles.map((v) => ({ value: v.id, label: v.name }))]}
        />
      ) : null}
      <SelectField
        label="Status"
        name="status"
        defaultValue={current.status}
        onChange={(e) => apply({ status: e.currentTarget.value })}
        options={[
          { value: "", label: "Any status" },
          ...POSITION_STATUSES.map((v) => ({ value: v, label: POSITION_STATUS_LABEL[v] })),
        ]}
      />
      <SelectField
        label="Instrument"
        name="instrument"
        defaultValue={current.instrument}
        onChange={(e) => apply({ instrument: e.currentTarget.value })}
        options={[{ value: "", label: "Any instrument" }, ...INSTRUMENTS.map((v) => ({ value: v, label: INSTRUMENT_LABEL[v] }))]}
      />
      <span className={s.filterNote} aria-live="polite">
        {shown === total ? `${total} ${total === 1 ? "position" : "positions"}` : `${shown} of ${total} positions`}
      </span>
    </div>
  );
}
