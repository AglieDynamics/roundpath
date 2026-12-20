/**
 * Reads an Excel workbook or Word document into citable text blocks for the claims step. The
 * reading (the container check, then the parser) runs in a worker thread with heap limits and
 * is terminated past the time limit, so a hostile or runaway file can't block or exhaust the
 * thread that serves requests. Every failure comes back as a reason the founder can act on,
 * never as an exception.
 *
 * Bundling: Turbopack (in `next dev` and `next build`) compiles
 * `new Worker(new URL("./worker.ts", import.meta.url), { ...options })` into a worker entry chunk
 * of its own, with everything worker.ts imports, ExcelJS and mammoth included. It must stay in
 * exactly this form: with options it can't see as an object literal (a bare variable), Turbopack
 * copies worker.ts as a plain asset instead, and the worker can't start.
 */
import { Worker, type WorkerOptions } from "node:worker_threads";
import type { OfficeKind } from "../material";
import { PARSE_TIME_LIMIT_MS, PARSER_HEAP_LIMITS } from "./limits";
import { notReadReason } from "./reasons";
import type { Extraction, ParseRequest } from "./types";
import { runInWorker } from "./worker-run";

export function extractOfficeFile(kind: OfficeKind, bytes: Buffer): Promise<Extraction> {
  return readInWorker(kind, bytes, (options) => new Worker(new URL("./worker.ts", import.meta.url), { ...options }));
}

/**
 * extractOfficeFile with the worker's start passed in. Tests start worker.ts through tsx,
 * because Vitest's own transform doesn't reach worker threads.
 */
export async function readInWorker(kind: OfficeKind, bytes: Buffer, start: (options: WorkerOptions) => Worker): Promise<Extraction> {
  const copy = new Uint8Array(bytes);
  const request: ParseRequest = { kind, bytes: copy };
  const outcome = await runInWorker<Extraction>(start, {
    workerData: request,
    transferList: [copy.buffer],
    timeoutMs: PARSE_TIME_LIMIT_MS,
    resourceLimits: PARSER_HEAP_LIMITS,
  });
  switch (outcome.status) {
    case "answered":
      return outcome.answer;
    case "timed_out":
      return { readable: false, reason: notReadReason(kind, "timed_out"), cause: new Error(`Parsing ran past ${PARSE_TIME_LIMIT_MS} ms; the worker was stopped`) };
    case "out_of_memory":
      return { readable: false, reason: notReadReason(kind, "out_of_memory"), cause: new Error("Parsing ran out of the worker's heap") };
    case "crashed":
      return { readable: false, reason: notReadReason(kind, "crashed"), cause: outcome.cause };
  }
}
