/**
 * What the Excel and Word readers hand the claims step. Each block is one citable unit of a
 * custom-content document: the API cites those documents block by block, so a block's anchor
 * says where in the file a cited claim came from. Pure: safe for tests.
 */

/** Where a block sits in its file: a sheet (and its row, except for the sheet's heading) or a paragraph. */
export type BlockAnchor = { kind: "sheet"; sheet: string; row: number | null } | { kind: "paragraph"; paragraph: number };

export type TextBlock = { text: string; anchor: BlockAnchor };

export type ExtractedText = {
  /** Never empty strings: the API rejects empty text blocks. */
  blocks: TextBlock[];
  /** How the text is laid out, for the reader. Sent as the document's context, which is never cited. */
  context: string;
  /** Parts of the file the reader's limits left out, each in words the founder can read. */
  omitted: string[];
};

export type Extraction =
  | ({ readable: true } & ExtractedText)
  /** `cause` is the parser's error when the file failed to parse, for the operator log. */
  | { readable: false; reason: string; cause?: unknown };
