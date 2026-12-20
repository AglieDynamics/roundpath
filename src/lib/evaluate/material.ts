/**
 * The founder's material for an order: the role of each file and whether the reader can open
 * it. PDFs are read page by page with citations; CSV is read as text; Excel workbooks are read
 * sheet by sheet and row by row, Word documents paragraph by paragraph (see ./extract). A file
 * the reader can't open stays attached to the order and is recorded as not read, with the
 * reason, in the claims register and the memo. Pure: safe for client and server.
 */
import { fileSize } from "@/lib/format";

export const ORDER_FILE_ROLES = ["deck", "model", "document"] as const;
export type OrderFileRole = (typeof ORDER_FILE_ROLES)[number];

export const ORDER_FILE_ROLE_LABEL: Record<OrderFileRole, string> = {
  deck: "Deck",
  model: "Financial model",
  document: "Other document",
};

export function isOrderFileRole(value: string): value is OrderFileRole {
  return (ORDER_FILE_ROLES as readonly string[]).includes(value);
}

/** CSV is sent as text; above this it would crowd the deck out of the model's context. */
export const MAX_TEXT_BYTES = 1024 ** 2;

export type OfficeKind = "xlsx" | "docx";
export const OFFICE_APP: Record<OfficeKind, string> = { xlsx: "Excel", docx: "Word" };

/**
 * Excel and Word files are ZIP archives. The reader refuses one whose entries really unpack to
 * more than this in total (checked before parsing), so a larger upload can't pass either; Word
 * images count here although their text isn't read. The parsers' memory is bounded by the
 * tighter caps on each part and on its markup (see extract/limits.ts), and parsing runs in a
 * worker thread with its own heap limit.
 */
export const MAX_OFFICE_UNPACKED_BYTES: Record<OfficeKind, number> = { xlsx: 50 * 1024 ** 2, docx: 100 * 1024 ** 2 };

/** What the founder can do with an Excel or Word file that is too big to read. */
export const OFFICE_SMALLER_COPY: Record<OfficeKind, string> = {
  xlsx: "Remove sheets the review doesn’t need, or export the key sheets as CSV.",
  docx: "Remove large images, or export the document as PDF.",
};

export const PDF = "application/pdf";
export const CSV = "text/csv";
export const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export type MaterialContentType = typeof PDF | typeof CSV | typeof XLSX | typeof DOCX;

export type Readability = { readable: true; kind: "pdf" | "text" | OfficeKind } | { readable: false; reason: string };

export function readability(file: { contentType: string; sizeBytes: number; status: string }): Readability {
  if (file.status !== "ready") return { readable: false, reason: "The upload didn’t finish." };
  switch (file.contentType) {
    case PDF:
      return { readable: true, kind: "pdf" };
    case CSV:
      return file.sizeBytes <= MAX_TEXT_BYTES
        ? { readable: true, kind: "text" }
        : { readable: false, reason: `CSV files over ${fileSize(MAX_TEXT_BYTES)} can’t be read in full. Upload a smaller extract.` };
    case XLSX:
      return officeReadability("xlsx", file.sizeBytes);
    case DOCX:
      return officeReadability("docx", file.sizeBytes);
    default:
      return { readable: false, reason: "This file type can’t be read." };
  }
}

/** An upload larger than the unpacked limit can't unpack to less, so it is refused before download. */
function officeReadability(kind: OfficeKind, sizeBytes: number): Readability {
  const limit = MAX_OFFICE_UNPACKED_BYTES[kind];
  return sizeBytes <= limit
    ? { readable: true, kind }
    : { readable: false, reason: `${OFFICE_APP[kind]} files over ${fileSize(limit)} can’t be read. ${OFFICE_SMALLER_COPY[kind]}` };
}

/** Deck first, then the model, then other documents: the order the reader sees them in. */
export function byRole<T extends { role: string }>(files: readonly T[]): T[] {
  const rank = (role: string) => (isOrderFileRole(role) ? ORDER_FILE_ROLES.indexOf(role) : ORDER_FILE_ROLES.length);
  return [...files].sort((a, b) => rank(a.role) - rank(b.role));
}
