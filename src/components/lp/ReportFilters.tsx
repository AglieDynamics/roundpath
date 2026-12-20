"use client";

import hs from "@/components/portfolio/positions/holdings.module.css";
import { SelectField } from "@/components/ui/Field";
import { useUrlTransition } from "@/components/site/UrlTransition";
import { REPORT_KINDS, REPORT_KIND_LABEL } from "@/lib/lp/template";

export type ReportFilterValues = { vehicle: string; period: string; kind: string; status: string };

/** Archive filters live in the URL, so a filtered view can be bookmarked or shared with the team. */
export function ReportFilters({
  path,
  vehicles,
  periods,
  current,
  shown,
}: {
  path: string;
  vehicles: { id: string; name: string }[];
  periods: { id: string; label: string }[];
  current: ReportFilterValues;
  shown: number;
}) {
  const { replace } = useUrlTransition();
  const apply = (patch: Partial<ReportFilterValues>) => {
    const next = { ...current, ...patch };
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(next)) if (value) query.set(key, value);
    const qs = query.toString();
    replace(qs ? `${path}?${qs}` : path);
  };
  const key = Object.values(current).join("|");

  return (
    <div className={hs.filters} key={key} role="search" aria-label="Filter reports">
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
        label="Quarter"
        name="period"
        defaultValue={current.period}
        onChange={(e) => apply({ period: e.currentTarget.value })}
        options={[{ value: "", label: "All quarters" }, ...periods.map((p) => ({ value: p.id, label: p.label }))]}
      />
      <SelectField
        label="Kind"
        name="kind"
        defaultValue={current.kind}
        onChange={(e) => apply({ kind: e.currentTarget.value })}
        options={[{ value: "", label: "Letters and statements" }, ...REPORT_KINDS.map((k) => ({ value: k, label: REPORT_KIND_LABEL[k] }))]}
      />
      <SelectField
        label="Status"
        name="status"
        defaultValue={current.status}
        onChange={(e) => apply({ status: e.currentTarget.value })}
        options={[
          { value: "", label: "Drafts and published" },
          { value: "draft", label: "Drafts" },
          { value: "published", label: "Published" },
        ]}
      />
      <span className={hs.filterNote} aria-live="polite">
        {shown} {shown === 1 ? "report" : "reports"}
      </span>
    </div>
  );
}
