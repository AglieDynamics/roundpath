/** Why an Excel or Word file wasn't read, in words the founder sees after "Not read:". Pure: safe for tests. */
import { fileSize } from "@/lib/format";
import { OFFICE_APP, OFFICE_SMALLER_COPY, type OfficeKind } from "../material";
import type { ContainerProblem } from "./container";
import { OFFICE_LIMITS, PARSE_TIME_LIMIT_MS } from "./limits";
import type { Extraction } from "./types";

export type NotReadProblem = ContainerProblem | "empty" | "timed_out" | "out_of_memory" | "crashed";

const FORMAT: Record<OfficeKind, { what: string; old: string; current: string; part: string; content: string; empty: string }> = {
  xlsx: {
    what: "an Excel workbook",
    old: ".xls",
    current: ".xlsx",
    part: "A sheet or another part of the workbook",
    content: "cells and formatting",
    empty: "The workbook has no values.",
  },
  docx: {
    what: "a Word document",
    old: ".doc",
    current: ".docx",
    part: "The document’s text or another part of it",
    content: "text and formatting",
    empty: "The document has no text.",
  },
};

export function notReadReason(kind: OfficeKind, problem: NotReadProblem): string {
  const app = OFFICE_APP[kind];
  const f = FORMAT[kind];
  const limits = OFFICE_LIMITS[kind];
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
      return `The file unpacks to more than ${fileSize(limits.unpackedBytes)}, more than the reader opens. ${OFFICE_SMALLER_COPY[kind]}`;
    case "part_too_large":
      return `${f.part} unpacks to more than ${fileSize(limits.partBytes)}, more than the reader opens. ${OFFICE_SMALLER_COPY[kind]}`;
    case "too_complex":
      return `The file holds more ${f.content} than the reader opens. ${OFFICE_SMALLER_COPY[kind]}`;
    case "timed_out":
      return `Reading the file took longer than ${PARSE_TIME_LIMIT_MS / 1000} seconds. ${OFFICE_SMALLER_COPY[kind]}`;
    case "out_of_memory":
      return `Reading the file needed more memory than the reader has. ${OFFICE_SMALLER_COPY[kind]}`;
    case "crashed":
      return `The reader stopped while opening the file. Save it again from ${app} and upload the new copy.`;
    case "empty":
      return f.empty;
  }
}

export function notRead(kind: OfficeKind, problem: NotReadProblem): Extraction {
  return { readable: false, reason: notReadReason(kind, problem) };
}
