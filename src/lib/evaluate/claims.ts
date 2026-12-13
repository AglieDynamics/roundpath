/**
 * Builds the claims register from Claude's cited answer. Claude writes one claim per line
 * ("D3 | The serviceable market is €131m a year") while reading the documents with
 * citations on; the API attaches citations to the text it writes. Each claim takes its
 * file and page from those citations, never from a page number Claude typed. A line with
 * no citation into the material is dropped: nothing is shown as coming from the material
 * unless the API says it does. Pure: safe for tests.
 */
import type { BetaContentBlock, BetaTextCitation } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { CitedClaim } from "@/db/schema/evaluation";
import { DIMENSION_IDS, type DimensionId } from "./engine";

/** The documents sent in the request, in order: citations refer to them by index. */
export type SourceDocument = { fileId: string; fileName: string };

/** A file attached to the order that the reader could not read, with the reason. */
export type UnreadFile = { fileId: string; fileName: string; reason: string };

export type ClaimDimension = DimensionId | "general";

const CLAIM_LINE = /^\s*(?:[-*•]\s*)?(D[1-8]|G)\s*\|\s*(.+?)\s*$/;

type Location = { documentIndex: number; page: number | null; quote: string };

function locate(citation: BetaTextCitation): Location | null {
  if (citation.type === "page_location") {
    return { documentIndex: citation.document_index, page: citation.start_page_number, quote: citation.cited_text };
  }
  if (citation.type === "char_location") {
    return { documentIndex: citation.document_index, page: null, quote: citation.cited_text };
  }
  return null;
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
export function parseClaimsRegister(content: readonly BetaContentBlock[], documents: readonly SourceDocument[]): CitedClaim[] {
  let text = "";
  const spans: { start: number; end: number; citations: BetaTextCitation[] }[] = [];
  for (const block of content) {
    if (block.type !== "text") continue;
    const start = text.length;
    text += block.text;
    spans.push({ start, end: text.length, citations: block.citations ?? [] });
  }

  const claims: CitedClaim[] = [];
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
    const location = spans
      .filter((s) => s.start < lineEnd && s.end > lineStart)
      .flatMap((s) => s.citations)
      .map(locate)
      .find((l): l is Location => l !== null && documents[l.documentIndex] !== undefined);
    if (!location) continue;

    const document = documents[location.documentIndex]!;
    claims.push({
      id: `C${claims.length + 1}`,
      dimension: isDimension(tag) ? tag : "general",
      claim: tidy(statement),
      quote: tidy(location.quote),
      fileId: document.fileId,
      fileName: document.fileName,
      page: location.page,
      status: "sourced",
    });
  }
  return claims;
}

/** Register entries for files the reader could not open, so the gap is on the record. */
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

/** "deck.pdf, page 5", or the file name alone for text files, which have no pages. */
export function citationLabel(claim: Pick<CitedClaim, "fileName" | "page">): string {
  return claim.page === null ? claim.fileName : `${claim.fileName}, page ${claim.page}`;
}

/** True for register entries that record an unread file rather than a claim from the material. */
export function isUnreadEntry(claim: CitedClaim): boolean {
  return claim.status === "unverified" && claim.quote === "" && claim.page === null && claim.id.startsWith("N");
}
