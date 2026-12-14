/**
 * Reads an Excel workbook or Word document into citable text blocks in the current thread:
 * the container check first (real unpacked sizes, encryption, format, markup), then the parser
 * on the clean archive it returns. Every failure comes back as a reason the founder can act on,
 * never as an exception. extractOfficeFile runs this in a worker thread; tests call it directly.
 * Pure: safe for tests.
 */
import type { OfficeKind } from "../material";
import { checkContainer, type PartRules } from "./container";
import { DOCUMENT_PARTS, readDocument } from "./docx";
import { OFFICE_LIMITS } from "./limits";
import { notRead, notReadReason } from "./reasons";
import type { ExtractedText, Extraction } from "./types";
import { readWorkbook, WORKBOOK_PARTS } from "./xlsx";

const READERS: Record<OfficeKind, { parts: PartRules; read: (archive: Buffer) => Promise<ExtractedText> }> = {
  xlsx: { parts: WORKBOOK_PARTS, read: readWorkbook },
  docx: { parts: DOCUMENT_PARTS, read: readDocument },
};

export async function parseOfficeFile(kind: OfficeKind, bytes: Buffer): Promise<Extraction> {
  const reader = READERS[kind];
  const container = checkContainer(bytes, OFFICE_LIMITS[kind], reader.parts);
  if (!container.ok) return notRead(kind, container.problem);

  let text: ExtractedText;
  try {
    text = await reader.read(container.archive);
  } catch (error) {
    // The parsers throw plain errors on files they can't make sense of; the caller logs the cause.
    // It is kept as an Error so the worker can post it back.
    return { readable: false, reason: notReadReason(kind, "damaged"), cause: error instanceof Error ? error : new Error(String(error)) };
  }
  return text.blocks.length > 0 ? { readable: true, ...text } : notRead(kind, "empty");
}
