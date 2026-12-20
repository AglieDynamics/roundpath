"use client";

import { useId } from "react";
import { FilterRail } from "@/components/site/FilterRail";
import f from "@/components/site/filters.module.css";
import { useUrlDraft } from "@/components/site/useUrlDraft";
import { Button } from "@/components/ui/Button";
import {
  activeFilters,
  cleanSearchText,
  clearedQuery,
  directorySearchParams,
  type DirectoryQuery,
} from "@/lib/directory/query";
import type { DirectoryFacets } from "@/lib/directory/types";
import { integer } from "@/lib/format";
import { MATCH_STAGES } from "@/lib/match/score";
import { COMPANY_STAGE_LABEL, SECTORS } from "@/lib/taxonomy";

const TYPING_DELAY_MS = 300;

/** Any filter change starts again from the first page. */
function toQuery(draft: DirectoryQuery): string {
  return directorySearchParams({ ...draft, q: cleanSearchText(draft.q), page: 1 }).toString();
}

function toggled<T>(values: readonly T[], value: T, on: boolean): T[] {
  return on ? [...values, value] : values.filter((v) => v !== value);
}

export function DirectoryFilters({ query, facets }: { query: DirectoryQuery; facets: DirectoryFacets }) {
  const { draft, apply } = useUrlDraft<DirectoryQuery>({
    path: "/directory",
    query: directorySearchParams(query).toString(),
    draftFromProps: () => query,
    toQuery,
  });
  const id = useId();
  const applied = activeFilters(draft).length;

  return (
    <FilterRail
      title="Filters"
      summary={applied === 0 ? "No filters" : `${applied} ${applied === 1 ? "filter" : "filters"} applied`}
      defaultCollapsed
      actions={
        applied > 0 ? (
          <Button variant="ghost" size="small" onClick={() => apply(clearedQuery(draft))}>
            Clear all
          </Button>
        ) : null
      }
    >
      <form className={f.body} role="search" aria-label="Filter investors" onSubmit={(e) => e.preventDefault()}>
        <div className={f.field}>
          <label htmlFor={`${id}-q`}>Keyword</label>
          <input
            id={`${id}-q`}
            type="search"
            className={f.control}
            placeholder="Name, focus, city…"
            value={draft.q}
            autoComplete="off"
            onChange={(e) => apply({ ...draft, q: e.target.value }, TYPING_DELAY_MS)}
          />
        </div>

        <fieldset className={f.fieldset}>
          <legend>Stage</legend>
          <div className={f.chips}>
            {MATCH_STAGES.map((stage) => (
              <label key={stage} className={f.chip}>
                <input
                  type="checkbox"
                  checked={draft.stages.includes(stage)}
                  onChange={(e) => apply({ ...draft, stages: toggled(draft.stages, stage, e.target.checked) })}
                />
                <span>{COMPANY_STAGE_LABEL[stage]}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className={f.fieldset}>
          <legend>Sector</legend>
          <div className={f.chips}>
            {SECTORS.map((sector) => (
              <label key={sector} className={f.chip}>
                <input
                  type="checkbox"
                  checked={draft.sectors.includes(sector)}
                  onChange={(e) => apply({ ...draft, sectors: toggled(draft.sectors, sector, e.target.checked) })}
                />
                <span>{sector}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <label className={f.field}>
          Region
          <select
            className={f.control}
            value={draft.region ?? ""}
            onChange={(e) => apply({ ...draft, region: e.target.value || null })}
          >
            <option value="">Anywhere</option>
            {facets.regions.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>

        <label className={f.field}>
          Country
          <select
            className={f.control}
            value={draft.country ?? ""}
            onChange={(e) => apply({ ...draft, country: e.target.value || null })}
          >
            <option value="">Any country</option>
            {facets.countries.map((c) => (
              <option key={c.value} value={c.value}>
                {c.value} ({integer(c.count)})
              </option>
            ))}
          </select>
        </label>

        <label className={f.field}>
          Type
          <select
            className={f.control}
            value={draft.type ?? ""}
            onChange={(e) => apply({ ...draft, type: e.target.value || null })}
          >
            <option value="">All types</option>
            {facets.types.map((t) => (
              <option key={t.value} value={t.value}>
                {t.value} ({integer(t.count)})
              </option>
            ))}
          </select>
        </label>

        <div>
          <label className={f.toggle}>
            <input
              type="checkbox"
              checked={draft.hasWebsite}
              onChange={(e) => apply({ ...draft, hasWebsite: e.target.checked })}
            />
            Has a website
          </label>
          <label className={f.toggle}>
            <input
              type="checkbox"
              checked={draft.withData}
              onChange={(e) => apply({ ...draft, withData: e.target.checked })}
            />
            Has stage or sector data
          </label>
        </div>
      </form>
    </FilterRail>
  );
}
