"use client";

import { useId } from "react";
import s from "./sourcing.module.css";

/**
 * Multi-select for countries: pick one at a time or a whole region; picked countries show as
 * chips that remove themselves. Native selects keep it usable by keyboard and on touch.
 */
export function CountryPicker({
  countries,
  regions,
  value,
  onChange,
  error,
  disabled = false,
}: {
  countries: readonly string[];
  regions: readonly { name: string; countries: readonly string[] }[];
  value: readonly string[];
  onChange: (next: string[]) => void;
  error?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const picked = new Set(value);
  const add = (more: readonly string[]) => onChange([...value, ...more.filter((c) => !picked.has(c))]);

  return (
    <fieldset className={s.fieldset} aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`} disabled={disabled}>
      <legend>Countries</legend>
      <p id={`${id}-hint`} className={s.pickerHint}>
        {value.length === 0 ? "None picked: you invest anywhere." : `${value.length} picked. Startups in the same region score partly.`}
      </p>
      <div className={s.pickRow}>
        <select
          className={s.select}
          aria-label="Add a country"
          value=""
          onChange={(e) => {
            if (e.target.value) add([e.target.value]);
          }}
        >
          <option value="">Add a country</option>
          {countries
            .filter((c) => !picked.has(c))
            .map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
        </select>
        <select
          className={s.select}
          aria-label="Add every country in a region"
          value=""
          onChange={(e) => {
            const region = regions.find((r) => r.name === e.target.value);
            if (region) add(region.countries);
          }}
        >
          <option value="">Add a region</option>
          {regions.map((r) => (
            <option key={r.name} value={r.name}>
              {r.name}
            </option>
          ))}
        </select>
      </div>
      {value.length > 0 ? (
        <ul className={s.picked} aria-label="Picked countries">
          {value.map((country) => (
            <li key={country}>
              <button type="button" onClick={() => onChange(value.filter((c) => c !== country))} aria-label={`Remove ${country}`}>
                {country}
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className={s.pickerError}>
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
