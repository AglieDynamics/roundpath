/** Shortlist statuses and the CSV export. Pure; safe for client and server. */
import { stageLabels } from "./types";

export const SHORTLIST_STATUSES = ["to_contact", "contacted", "meeting", "passed"] as const;
export type ShortlistStatus = (typeof SHORTLIST_STATUSES)[number];

export const SHORTLIST_STATUS_LABEL: Record<ShortlistStatus, string> = {
  to_contact: "To contact",
  contacted: "Contacted",
  meeting: "Meeting",
  passed: "Passed",
};

export const MAX_NOTE_LENGTH = 500;

/** Stored statuses outside the list read as "To contact". */
export function toShortlistStatus(value: string): ShortlistStatus {
  return (SHORTLIST_STATUSES as readonly string[]).includes(value) ? (value as ShortlistStatus) : "to_contact";
}

export type ShortlistExportRow = {
  id: string;
  name: string;
  type: string;
  location: string | null;
  stageCodes: string | null;
  sectors: string[];
  chequeText: string | null;
  fundSizeText: string | null;
  fundYear: number | null;
  website: string | null;
  linkedinUrl: string | null;
  status: ShortlistStatus;
  note: string | null;
};

const HEADER = [
  "ID",
  "Name",
  "Type",
  "Location",
  "Stages",
  "Sectors",
  "Cheque",
  "Latest fund",
  "Website",
  "LinkedIn",
  "Status",
  "Notes",
];

/**
 * One CSV field, quoted. Values that a spreadsheet would run as a formula (starting with
 * =, +, -, @, tab or carriage return) are prefixed with an apostrophe.
 */
export function csvField(value: string | number | null | undefined): string {
  let text = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function latestFund(row: ShortlistExportRow): string {
  if (!row.fundSizeText) return row.fundYear ? String(row.fundYear) : "";
  return row.fundYear ? `${row.fundSizeText} (${row.fundYear})` : row.fundSizeText;
}

/** The shortlist as CSV with CRLF line ends, for Excel, Numbers and Google Sheets. */
export function shortlistCsv(rows: readonly ShortlistExportRow[]): string {
  const lines = rows.map((r) =>
    [
      r.id,
      r.name,
      r.type,
      r.location,
      stageLabels(r.stageCodes).join("; "),
      r.sectors.join("; "),
      r.chequeText,
      latestFund(r),
      r.website,
      r.linkedinUrl,
      SHORTLIST_STATUS_LABEL[r.status],
      r.note,
    ]
      .map(csvField)
      .join(","),
  );
  return [HEADER.map(csvField).join(","), ...lines].join("\r\n") + "\r\n";
}
