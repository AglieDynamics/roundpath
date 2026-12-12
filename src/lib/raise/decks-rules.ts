/** Deck version and link-option rules. Pure: safe for client, server and tests. */

export const DECK_LABEL_MAX = 80;
export const RECIPIENT_LABEL_MAX = 120;
export const LINK_PASSWORD_MIN = 6;
export const LINK_PASSWORD_MAX = 128;

/** A readable default label from an uploaded file name: "Acme_Seed-Deck v3.pdf" -> "Acme Seed Deck v3". */
export function labelFromFilename(filename: string): string {
  const base = filename
    .replace(/\.[^./\\]+$/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (base || "Pitch deck").slice(0, DECK_LABEL_MAX);
}

/** A PDF by declared type or, when the browser leaves the type blank, by extension. */
export function looksLikePdf(file: { name: string; type: string }): boolean {
  return file.type === "application/pdf" || (file.type === "" && /\.pdf$/i.test(file.name));
}

/**
 * The last moment of a calendar day in the browser's time zone, so a link that "expires on
 * 31 Dec" works through the founder's 31 Dec. Returns null for anything but YYYY-MM-DD.
 */
export function endOfLocalDay(ymd: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59, 999);
  return d.getDate() === Number(m[3]) ? d : null;
}

export function versionLabel(version: number): string {
  return `v${version}`;
}
