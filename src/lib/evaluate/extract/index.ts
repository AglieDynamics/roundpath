/**
 * Reads an Excel workbook or Word document into citable text blocks for the claims step.
 * The file is checked before any parser sees it (real unpacked size, encryption, format),
 * parsing is time-boxed, and every failure comes back as a reason the founder can act on,
 * never as an exception. Pure: safe for tests.
 */
import { fileSize } from "@/lib/format";
import { MAX_OFFICE_UNPACKED_BYTES, OFFICE_APP, OFFICE_SMALLER_COPY, type OfficeKind } from "../material";
import { checkContainer, type ContainerProblem } from "./container";
import { readDocument } from "./docx";
import { ParseTimedOut, withinTimeLimit } from "./time-limit";
import type { ExtractedText, Extraction } from "./types";
import { readWorkbook } from "./xlsx";

/** Generous for files under the unpacked limit; a parse that runs past it is stuck or hostile. */
export const PARSE_TIME_LIMIT_MS = 30_000;

type Problem = ContainerProblem | "timed_out" | "empty";

const FORMAT: Record<OfficeKind, { what: string; old: string; current: string; empty: string }> = {
  xlsx: { what: "an Excel workbook", old: ".xls", current: ".xlsx", empty: "The workbook has no values." },
  docx: { what: "a Word document", old: ".doc", current: ".docx", empty: "The document has no text." },
};

/** Why the file wasn't read, in words the founder sees after "Not read:". */
export function notReadReason(kind: OfficeKind, problem: Problem): string {
  const app = OFFICE_APP[kind];
  const f = FORMAT[kind];
  switch (problem) {
    case "password_protected":
      return "The file is password-protected. Remove the password and upload it again.";
    case "legacy_format":
      return `The file is in the older ${app} format (${f.old}). Save it as ${f.current} and upload it again.`;
    case "damaged":
      return `The file is damaged or isn’t ${f.what}. Save it again from ${app} and upload the new copy.`;
    case "unsupported":
      return `The file is saved in a way the reader can’t open. Save it again from ${app} and upload the new copy.`;
    case "too_large":
      return `The file unpacks to more than ${fileSize(MAX_OFFICE_UNPACKED_BYTES[kind])}, more than the reader opens. ${OFFICE_SMALLER_COPY[kind]}`;
    case "timed_out":
      return `Reading the file took longer than ${PARSE_TIME_LIMIT_MS / 1000} seconds. ${OFFICE_SMALLER_COPY[kind]}`;
    case "empty":
      return f.empty;
  }
}

export async function extractOfficeFile(kind: OfficeKind, bytes: Buffer): Promise<Extraction> {
  const container = checkContainer(bytes, MAX_OFFICE_UNPACKED_BYTES[kind]);
  if (!container.ok) return { readable: false, reason: notReadReason(kind, container.problem) };

  let text: ExtractedText;
  try {
    text = await withinTimeLimit(PARSE_TIME_LIMIT_MS, () => (kind === "xlsx" ? readWorkbook(bytes) : readDocument(bytes)));
  } catch (error) {
    if (error instanceof ParseTimedOut) return { readable: false, reason: notReadReason(kind, "timed_out") };
    // The parsers throw plain errors on files they can't make sense of; the caller logs the cause.
    return { readable: false, reason: notReadReason(kind, "damaged"), cause: error };
  }
  return text.blocks.length > 0 ? { readable: true, ...text } : { readable: false, reason: notReadReason(kind, "empty") };
}
