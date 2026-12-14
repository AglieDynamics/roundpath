/**
 * Checks an Excel or Word upload before a parser opens it. Office files are ZIP archives, and a
 * hostile one can unpack to gigabytes from a few kilobytes, declare sizes it doesn't have, or
 * point many entries at the same data. So the declared sizes are ignored: every entry the
 * central directory lists is inflated here against a running budget, and the archive is
 * refused as soon as its real unpacked size passes the limit. Password-protected Office files
 * are not ZIP archives but encrypted OLE containers, and the older .xls and .doc formats are
 * OLE too; both are told apart by signature. Pure: safe for tests.
 */
import { inflateRawSync } from "node:zlib";

export type ContainerProblem = "password_protected" | "legacy_format" | "damaged" | "unsupported" | "too_large";
export type ContainerCheck = { ok: true } | { ok: false; problem: ContainerProblem };

/** A workbook with a few hundred sheets has under a thousand entries. */
export const MAX_ENTRIES = 10_000;

const OLE_SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
/** The stream an encrypted Office file keeps its package in, named in UTF-16 as OLE stores names. */
const ENCRYPTED_PACKAGE = Buffer.from("EncryptedPackage", "utf16le");

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const LOCAL_HEADER = 0x04034b50;
const END_OF_DIRECTORY_SIZE = 22;
const DIRECTORY_ENTRY_SIZE = 46;
const LOCAL_HEADER_SIZE = 30;
const MAX_COMMENT_SIZE = 0xffff;
/** ZIP64 moves counts, sizes and offsets that don't fit into extra fields and leaves these markers. */
const ZIP64_COUNT = 0xffff;
const ZIP64_SIZE = 0xffffffff;
const STORED = 0;
const DEFLATED = 8;
const ENCRYPTED_FLAG = 0x1;

const refuse = (problem: ContainerProblem): ContainerCheck => ({ ok: false, problem });

/** Refuses the file unless it is a plain ZIP archive whose entries really unpack to `maxUnpackedBytes` or less. */
export function checkContainer(bytes: Buffer, maxUnpackedBytes: number): ContainerCheck {
  if (bytes.subarray(0, OLE_SIGNATURE.length).equals(OLE_SIGNATURE)) {
    return refuse(bytes.includes(ENCRYPTED_PACKAGE) ? "password_protected" : "legacy_format");
  }
  const end = findEndOfDirectory(bytes);
  if (end < 0) return refuse("damaged");
  const entries = bytes.readUInt16LE(end + 10);
  const directoryOffset = bytes.readUInt32LE(end + 16);
  // ZIP64 exists for archives past 4 GB or 65,535 entries, far beyond what the reader opens.
  if (entries === ZIP64_COUNT || directoryOffset === ZIP64_SIZE) return refuse("unsupported");
  if (entries > MAX_ENTRIES) return refuse("too_large");

  let position = directoryOffset;
  let unpacked = 0;
  for (let i = 0; i < entries; i++) {
    if (position + DIRECTORY_ENTRY_SIZE > bytes.length || bytes.readUInt32LE(position) !== DIRECTORY_ENTRY) return refuse("damaged");
    const flags = bytes.readUInt16LE(position + 8);
    const method = bytes.readUInt16LE(position + 10);
    const compressedSize = bytes.readUInt32LE(position + 20);
    const localOffset = bytes.readUInt32LE(position + 42);
    if ((flags & ENCRYPTED_FLAG) !== 0) return refuse("password_protected");
    if (method !== STORED && method !== DEFLATED) return refuse("unsupported");
    if (compressedSize === ZIP64_SIZE || localOffset === ZIP64_SIZE) return refuse("unsupported");

    const data = entryData(bytes, localOffset, compressedSize);
    if (data === null) return refuse("damaged");
    const size = method === STORED ? data.byteLength : inflatedSize(data, maxUnpackedBytes - unpacked);
    if (typeof size !== "number") return refuse(size);
    unpacked += size;
    if (unpacked > maxUnpackedBytes) return refuse("too_large");

    const variableLength = bytes.readUInt16LE(position + 28) + bytes.readUInt16LE(position + 30) + bytes.readUInt16LE(position + 32);
    position += DIRECTORY_ENTRY_SIZE + variableLength;
  }
  return { ok: true };
}

/** The end-of-central-directory record sits in the last 22 bytes plus an optional comment. */
function findEndOfDirectory(bytes: Buffer): number {
  const last = bytes.length - END_OF_DIRECTORY_SIZE;
  const first = Math.max(0, last - MAX_COMMENT_SIZE);
  for (let i = last; i >= first; i--) {
    if (bytes.readUInt32LE(i) === END_OF_DIRECTORY) return i;
  }
  return -1;
}

/** An entry's compressed bytes, found through its local header; null when they lie outside the file. */
function entryData(bytes: Buffer, localOffset: number, compressedSize: number): Buffer | null {
  if (localOffset + LOCAL_HEADER_SIZE > bytes.length || bytes.readUInt32LE(localOffset) !== LOCAL_HEADER) return null;
  const start = localOffset + LOCAL_HEADER_SIZE + bytes.readUInt16LE(localOffset + 26) + bytes.readUInt16LE(localOffset + 28);
  return start + compressedSize <= bytes.length ? bytes.subarray(start, start + compressedSize) : null;
}

/** The real inflated size, stopping as soon as it passes what is left of the budget. */
function inflatedSize(data: Buffer, budget: number): number | "too_large" | "damaged" {
  try {
    // maxOutputLength must be at least 1; anything inflated past an empty budget fails the total check.
    return inflateRawSync(data, { maxOutputLength: Math.max(1, budget) }).byteLength;
  } catch (error) {
    const code = error instanceof Error && "code" in error ? error.code : undefined;
    if (code === "ERR_BUFFER_TOO_LARGE") return "too_large";
    // zlib reports corrupt or truncated streams with Z_* codes (Z_DATA_ERROR, Z_BUF_ERROR).
    if (typeof code === "string" && code.startsWith("Z_")) return "damaged";
    throw error;
  }
}
