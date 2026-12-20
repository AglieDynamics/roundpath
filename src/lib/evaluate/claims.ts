/**
 * Builds the claims register from Claude's cited answer. Claude writes one claim per line
 * ("D3 | The serviceable market is €131m a year") while reading the documents with
 * citations on; the API attaches citations to the text it writes. Each claim takes its file
 * and its place in the file from those citations, never from a number Claude typed: the page
 * of a PDF, the sheet and rows of an Excel workbook, the paragraphs of a Word document. A
 * line with no citation into the material is dropped: nothing is shown as coming from the
 * material unless the API says it does. Pure: safe for tests.
 */
import type { BetaContentBlock, BetaTextCitation } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { z } from "zod";
import type { CitedClaim } from "@/db/schema/evaluation";
import { DIMENSION_IDS, type DimensionId } from "./engine";
import { numbered } from "./extract/omitted";
import type { BlockAnchor } from "./extract/types";

/**
 * The documents sent in the request, in order: citations refer to them by index. Excel and
 * Word files are sent as custom-content documents and cited by block; `anchors` says where
 * each block sits in the file, by block index.
 */
export type SourceDocument = { fileId: string; fileName: string; anchors?: readonly BlockAnchor[] };

/** A file attached to the order, or a part of one, that the reader could not read, with the reason. */
export type UnreadFile = { fileId: string; fileName: string; reason: string };

export type ClaimDimension = DimensionId | "general";

const rowRange = z.object({ first: z.int().positive(), last: z.int().positive() });

const claimLocationSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("sheet"), sheet: z.string().min(1), rows: rowRange.nullable() }),
  z.object({ kind: z.literal("paragraphs"), first: z.int().positive(), last: z.int().positive() }),
]);

/** Where in an Excel or Word file a claim was cited. PDF claims carry `page` instead; CSV claims neither. */
export type ClaimLocation = z.infer<typeof claimLocationSchema>;

/**
 * A register entry as this module writes it. The stored type (CitedClaim, in the shared
 * schema) doesn't declare `location`, and claims stored before Excel and Word were read have
 * none, so it is checked whenever it is read back (see citationLabel).
 */
export type RegisterClaim = CitedClaim & { location?: ClaimLocation };

const CLAIM_LINE = /^\s*(?:[-*•]\s*)?(D[1-8]|G)\s*\|\s*(.+?)\s*$/;

type Located = {
  documentIndex: number;
  page: number | null;
  /** Block index range, end exclusive, for custom-content documents. */
  blocks: { start: number; end: number } | null;
  quote: string;
};

function locate(citation: BetaTextCitation): Located | null {
  switch (citation.type) {
    case "page_location":
      return { documentIndex: citation.document_index, page: citation.start_page_number, blocks: null, quote: citation.cited_text };
    case "char_location":
      return { documentIndex: citation.document_index, page: null, blocks: null, quote: citation.cited_text };
    case "content_block_location":
      return {
        documentIndex: citation.document_index,
        page: null,
        blocks: { start: citation.start_block_index, end: citation.end_block_index },
        quote: citation.cited_text,
      };
    default:
      return null;
  }
}

/** The sheet and rows, or the paragraphs, that a run of cited blocks covers. */
function blockLocation(anchors: readonly BlockAnchor[]): ClaimLocation | null {
  const first = anchors[0];
  if (!first) return null;
  if (first.kind === "paragraph") {
    const numbers = anchors.flatMap((a) => (a.kind === "paragraph" ? [a.paragraph] : []));
    return { kind: "paragraphs", first: Math.min(...numbers), last: Math.max(...numbers) };
  }
  // A citation that runs into the next sheet is placed on the sheet it starts in.
  const rows = anchors.flatMap((a) => (a.kind === "sheet" && a.sheet === first.sheet && a.row !== null ? [a.row] : []));
  return { kind: "sheet", sheet: first.sheet, rows: rows.length > 0 ? { first: Math.min(...rows), last: Math.max(...rows) } : null };
}

function tidy(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function isDimension(tag: string): tag is DimensionId {
  return (DIMENSION_IDS as readonly string[]).includes(tag);
}

/**
 * Turns the text blocks of a cited answer into claims C1, C2, ... Each claim keeps the
 * first citation on its line that points into one of `documents`.
 */
export function parseClaimsRegister(content: readonly BetaContentBlock[], documents: readonly SourceDocument[]): RegisterClaim[] {
  let text = "";
  const spans: { start: number; end: number; citations: BetaTextCitation[] }[] = [];
  for (const block of content) {
    if (block.type !== "text") continue;
    const start = text.length;
    text += block.text;
    spans.push({ start, end: text.length, citations: block.citations ?? [] });
  }

  const claims: RegisterClaim[] = [];
  let offset = 0;
  for (const line of text.split("\n")) {
    const lineStart = offset;
    const lineEnd = offset + line.length;
    offset = lineEnd + 1;

    const match = CLAIM_LINE.exec(line);
    if (!match) continue;
    // Both groups are required by the pattern.
    const tag = match[1]!;
    const statement = match[2]!;
    const cited = spans
      .filter((s) => s.start < lineEnd && s.end > lineStart)
      .flatMap((s) => s.citations)
      .map(locate)
      .find((l): l is Located => l !== null && documents[l.documentIndex] !== undefined);
    if (!cited) continue;

    const document = documents[cited.documentIndex]!;
    const location = cited.blocks && document.anchors ? blockLocation(document.anchors.slice(cited.blocks.start, cited.blocks.end)) : null;
    claims.push({
      id: `C${claims.length + 1}`,
      dimension: isDimension(tag) ? tag : "general",
      claim: tidy(statement),
      quote: tidy(cited.quote),
      fileId: document.fileId,
      fileName: document.fileName,
      page: cited.page,
      status: "sourced",
      ...(location ? { location } : {}),
    });
  }
  return claims;
}

/** Register entries for files, or parts of files, the reader could not read, so the gap is on the record. */
export function unreadFileClaims(files: readonly UnreadFile[]): CitedClaim[] {
  return files.map((f, i) => ({
    id: `N${i + 1}`,
    dimension: "general",
    claim: `Not read: ${f.reason}`,
    quote: "",
    fileId: f.fileId,
    fileName: f.fileName,
    page: null,
    status: "unverified",
  }));
}

function locationText(location: ClaimLocation): string {
  if (location.kind === "paragraphs") return numbered("paragraph", location.first, location.last);
  return location.rows ? `sheet ${location.sheet}, ${numbered("row", location.rows.first, location.rows.last)}` : `sheet ${location.sheet}`;
}

/**
 * "deck.pdf, page 5", "model.xlsx, sheet P&L, row 14", "plan.docx, paragraph 12", or the file
 * name alone for CSV. `location` comes from stored JSON, so one that doesn't match the schema
 * is left out of the label rather than trusted.
 */
export function citationLabel(claim: Pick<CitedClaim, "fileName" | "page"> & { location?: unknown }): string {
  if (claim.page !== null) return `${claim.fileName}, page ${claim.page}`;
  const location = claimLocationSchema.safeParse(claim.location);
  return location.success ? `${claim.fileName}, ${locationText(location.data)}` : claim.fileName;
}

/** True for register entries that record an unread file rather than a claim from the material. */
export function isUnreadEntry(claim: CitedClaim): boolean {
  return claim.status === "unverified" && claim.quote === "" && claim.page === null && claim.id.startsWith("N");
}
