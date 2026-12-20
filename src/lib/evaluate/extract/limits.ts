/**
 * How much of an Excel or Word file the reader opens, and how long and how much memory the
 * parse may take. The container check enforces the sizes before a parser runs; the worker that
 * runs the parser enforces the time and heap limits. Pure: safe for tests.
 */
import type { ResourceLimits } from "node:worker_threads";
import { MAX_OFFICE_UNPACKED_BYTES, type OfficeKind } from "../material";
import type { ContainerLimits } from "./container";

const MB = 1024 ** 2;

/**
 * The markup caps keep each parser well under the worker's heap limit (measured with 512 MB:
 * mammoth's DOM ran out of memory at about 1,000,000 tags and attributes, ExcelJS's model
 * used about 330 MB for 4,000,000). A 100-page Word document or a ten-sheet financial model
 * stays far below them.
 */
export const OFFICE_LIMITS: Record<OfficeKind, ContainerLimits> = {
  xlsx: { unpackedBytes: MAX_OFFICE_UNPACKED_BYTES.xlsx, partBytes: 15 * MB, markup: 2_500_000 },
  docx: { unpackedBytes: MAX_OFFICE_UNPACKED_BYTES.docx, partBytes: 10 * MB, markup: 500_000 },
};

/** Generous for files within the limits above; a parse that runs past it is stuck or hostile. */
export const PARSE_TIME_LIMIT_MS = 30_000;

/**
 * The parser worker's heap: room for the markup caps above with margin, a fraction of a
 * function's memory. V8 lets a process-wide --max-old-space-size (which `next dev` sets)
 * override it, so there the caps above are what bound the parsers' memory.
 */
export const PARSER_HEAP_LIMITS: ResourceLimits = { maxOldGenerationSizeMb: 512, maxYoungGenerationSizeMb: 64 };
