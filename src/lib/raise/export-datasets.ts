/** Raise CRM exports, served by /w/[slug]/raise/export/[dataset]. Safe for client and server. */

export const EXPORT_DATASETS = [
  "pipeline.csv",
  "outreach.csv",
  "tasks.csv",
  "submissions.csv",
  "deck-views.csv",
  "round-report.pdf",
] as const;

export type ExportDataset = (typeof EXPORT_DATASETS)[number];
export type CsvDataset = Exclude<ExportDataset, "round-report.pdf">;

export const EXPORT_LABEL: Record<ExportDataset, string> = {
  "round-report.pdf": "Round report (PDF)",
  "pipeline.csv": "Pipeline (CSV)",
  "outreach.csv": "Outreach log (CSV)",
  "tasks.csv": "Tasks (CSV)",
  "submissions.csv": "Submissions (CSV)",
  "deck-views.csv": "Deck views (CSV)",
};

export function isExportDataset(value: string): value is ExportDataset {
  return (EXPORT_DATASETS as readonly string[]).includes(value);
}

/** Download name, e.g. acme-pipeline-2026-12-11.csv. */
export function exportFilename(slug: string, dataset: ExportDataset, today: string): string {
  const dot = dataset.lastIndexOf(".");
  return `${slug}-${dataset.slice(0, dot)}-${today}${dataset.slice(dot)}`;
}
