/**
 * Word documents as text the reader can cite paragraph by paragraph: one block per paragraph
 * with text, numbered from the start of the document. Table cells are paragraphs too, in
 * reading order; line breaks inside a paragraph are dropped. Capped in characters per
 * paragraph (cut, marked with an ellipsis) and per document (the rest is listed as left out).
 * Run only after checkContainer has passed the file. Pure: safe for tests.
 */
import mammoth from "mammoth";
import { numbered, omittedContext, overLimit } from "./omitted";
import type { ExtractedText, TextBlock } from "./types";

export const DOCUMENT_LIMITS = {
  /** A few pages of dense text; keeps one runaway paragraph from taking the whole budget. */
  charsPerParagraph: 10_000,
  /** Keeps one document from crowding the deck out of the reader's context. */
  charsPerDocument: 300_000,
} as const;

const CONTEXT = "A Word document, one paragraph per passage, in order. Table cells are separate paragraphs, row by row.";

export async function readDocument(bytes: Buffer): Promise<ExtractedText> {
  // Raw text ends every paragraph with a blank line, table cells included.
  const { value } = await mammoth.extractRawText({ buffer: bytes });
  const paragraphs = value
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => p !== "");

  const blocks: TextBlock[] = [];
  const omitted: string[] = [];
  let chars = 0;
  for (const [index, paragraph] of paragraphs.entries()) {
    const text =
      paragraph.length > DOCUMENT_LIMITS.charsPerParagraph ? `${paragraph.slice(0, DOCUMENT_LIMITS.charsPerParagraph)}…` : paragraph;
    if (chars + text.length > DOCUMENT_LIMITS.charsPerDocument) {
      omitted.push(overLimit(numbered("paragraph", index + 1, paragraphs.length), DOCUMENT_LIMITS.charsPerDocument, "characters", "document"));
      break;
    }
    blocks.push({ text, anchor: { kind: "paragraph", paragraph: index + 1 } });
    chars += text.length;
  }
  return { blocks, omitted, context: CONTEXT + omittedContext(omitted) };
}
