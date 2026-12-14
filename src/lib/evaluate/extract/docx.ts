/**
 * Word documents as text the reader can cite paragraph by paragraph: one block per paragraph
 * with text, numbered from the start of the document. Table cells are paragraphs too, in
 * reading order; line breaks inside a paragraph are dropped. Capped in characters per
 * paragraph (cut, marked with an ellipsis) and per document (the rest is listed as left out).
 * Run only on the archive checkContainer returns, with DOCUMENT_PARTS. Pure: safe for tests.
 */
import mammoth from "mammoth";
import type { PartRules } from "./container";
import { collapsed, numbered, omittedContext, overLimit } from "./omitted";
import type { ExtractedText, TextBlock } from "./types";

export const DOCUMENT_LIMITS = {
  /** A few pages of dense text; keeps one runaway paragraph from taking the whole budget. */
  charsPerParagraph: 10_000,
  /** Keeps one document from crowding the deck out of the reader's context. */
  charsPerDocument: 300_000,
} as const;

/**
 * How mammoth treats a document's parts. It opens whichever parts the relationships name, so
 * a hostile file can point it at any entry; only XML parts are passed on, and those are
 * capped and counted. Images and other files are never read for text, so they stay out.
 */
export const DOCUMENT_PARTS: PartRules = {
  isXml: (name) => /\.(xml|rels)$/i.test(name),
  keepOtherParts: false,
  rewrite: (_name, content) => content,
};

const CONTEXT = "A Word document, one paragraph per passage, in order. Table cells are separate paragraphs, row by row.";

export async function readDocument(bytes: Buffer): Promise<ExtractedText> {
  // Raw text ends every paragraph with a blank line, table cells included.
  const { value } = await mammoth.extractRawText({ buffer: bytes });
  const paragraphs = value.split(/\n{2,}/).filter((p) => /\S/.test(p));

  const blocks: TextBlock[] = [];
  const omitted: string[] = [];
  let chars = 0;
  for (const [index, paragraph] of paragraphs.entries()) {
    const text = collapsed(paragraph, DOCUMENT_LIMITS.charsPerParagraph);
    if (chars + text.length > DOCUMENT_LIMITS.charsPerDocument) {
      omitted.push(overLimit(numbered("paragraph", index + 1, paragraphs.length), DOCUMENT_LIMITS.charsPerDocument, "characters", "document"));
      break;
    }
    blocks.push({ text, anchor: { kind: "paragraph", paragraph: index + 1 } });
    chars += text.length;
  }
  return { blocks, omitted, context: CONTEXT + omittedContext(omitted) };
}
