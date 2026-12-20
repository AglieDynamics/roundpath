"use client";

import { useRef } from "react";
import { EXPORT_DATASETS, EXPORT_LABEL } from "@/lib/raise/export-datasets";
import s from "./dashboard.module.css";

/** Download menu for the round report (PDF) and the CSV exports. Works in read-only mode too. */
export function ExportMenu({ slug }: { slug: string }) {
  const summary = useRef<HTMLElement>(null);
  return (
    <details
      className={s.menu}
      onKeyDown={(e) => {
        if (e.key === "Escape" && e.currentTarget.open) {
          e.currentTarget.open = false;
          summary.current?.focus();
        }
      }}
    >
      <summary ref={summary}>
        Export
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </summary>
      <div className={s.menuPanel}>
        <p className={s.menuNote}>The report covers the current round; CSV files cover every round.</p>
        {EXPORT_DATASETS.map((dataset) => (
          <a key={dataset} href={`/w/${slug}/raise/export/${dataset}`} download>
            {EXPORT_LABEL[dataset]}
          </a>
        ))}
      </div>
    </details>
  );
}
