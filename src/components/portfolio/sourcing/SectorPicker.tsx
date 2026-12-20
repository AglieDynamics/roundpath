"use client";

import { useId } from "react";
import { SECTORS } from "@/lib/taxonomy";
import s from "./sourcing.module.css";

/**
 * Sector chips. Controlled; each checkbox carries `name`, so a surrounding form's FormData
 * holds the picks. With `max`, further chips are disabled once the limit is reached.
 */
export function SectorPicker({
  legend,
  name,
  value,
  onChange,
  max,
  error,
  disabled = false,
}: {
  legend: string;
  name: string;
  value: readonly string[];
  onChange: (next: string[]) => void;
  max?: number;
  error?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const full = max !== undefined && value.length >= max;
  const hint = max === undefined ? `${value.length} chosen` : full ? `Up to ${max}. Remove one to pick another.` : `Up to ${max} · ${value.length} chosen`;

  return (
    <fieldset className={s.fieldset} aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`} disabled={disabled}>
      <legend>{legend}</legend>
      <p id={`${id}-hint`} className={s.pickerHint} data-warn={full} role="status">
        {hint}
      </p>
      <div className={s.chips}>
        {SECTORS.map((sector) => {
          const checked = value.includes(sector);
          return (
            <label key={sector} className={s.chip}>
              <input
                type="checkbox"
                name={name}
                value={sector}
                checked={checked}
                disabled={!checked && full}
                onChange={(e) => onChange(e.target.checked ? [...value, sector] : value.filter((v) => v !== sector))}
              />
              <span>{sector}</span>
            </label>
          );
        })}
      </div>
      {error ? (
        <p id={`${id}-error`} className={s.pickerError}>
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
