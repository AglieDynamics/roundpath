/**
 * Worker thread entry: reads one Excel or Word file away from the thread that serves requests
 * and posts the Extraction back. extractOfficeFile starts it with heap limits and terminates
 * it when it runs past the time limit.
 */
import { parentPort, workerData } from "node:worker_threads";
import { parseOfficeFile } from "./parse";
import type { ParseRequest } from "./types";

function isParseRequest(value: unknown): value is ParseRequest {
  return (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    (value.kind === "xlsx" || value.kind === "docx") &&
    "bytes" in value &&
    value.bytes instanceof Uint8Array
  );
}

const port = parentPort;
if (port === null) throw new Error("The Office file reader runs only as a worker thread.");
if (!isParseRequest(workerData)) throw new Error("The Office file reader was started without a file to read.");

const { kind, bytes } = workerData;
// parseOfficeFile turns parser failures into reasons; anything it throws ends the worker with an
// error event, which the caller reports as the reader stopping.
void parseOfficeFile(kind, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)).then((extraction) => port.postMessage(extraction));
