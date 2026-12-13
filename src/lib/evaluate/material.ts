/**
 * The founder's material for an order: the role of each file and whether the reader can open
 * it. PDFs are read page by page with citations; CSV is read as text. Excel and Word files
 * need a parser this app doesn't have yet, so they stay attached to the order, are recorded
 * as not read, and the memo says so. Pure: safe for client and server.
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

export const PDF = "application/pdf";
export const CSV = "text/csv";
export const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export type MaterialContentType = typeof PDF | typeof CSV | typeof XLSX | typeof DOCX;

export type Readability = { readable: true; kind: "pdf" | "text" } | { readable: false; reason: string };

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
      return { readable: false, reason: "Excel files can’t be read yet. Export the model as PDF or CSV to have it read." };
    case DOCX:
      return { readable: false, reason: "Word files can’t be read yet. Export the document as PDF to have it read." };
    default:
      return { readable: false, reason: "This file type can’t be read." };
  }
}

/** Deck first, then the model, then other documents: the order the reader sees them in. */
export function byRole<T extends { role: string }>(files: readonly T[]): T[] {
  const rank = (role: string) => (isOrderFileRole(role) ? ORDER_FILE_ROLES.indexOf(role) : ORDER_FILE_ROLES.length);
  return [...files].sort((a, b) => rank(a.role) - rank(b.role));
}
