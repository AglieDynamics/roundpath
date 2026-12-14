/**
 * Checks an Excel or Word upload before a parser opens it, and hands the parser a clean copy.
 *
 * Office files are ZIP archives. A hostile one can unpack to gigabytes from a few kilobytes,
 * declare sizes it doesn't have, point many entries at the same data, or be laid out so that
 * this check and the parsers' ZIP reader (JSZip) see different entries: JSZip reads every
 * directory record it finds whatever count the end record declares, takes names from the
 * local headers and resolves "." and ".." in them, and shifts every offset when bytes are
 * prepended. So the archive must be laid out exactly as its end record says, with nothing
 * before or between its parts; names must be unique as JSZip resolves them; every entry is
 * inflated here against a running budget, whatever its headers claim; and each part the parser
 * reads as XML is capped on its own and its tags and attributes are counted, because the
 * parsers build objects for each. The parser then gets an archive rebuilt from the entries
 * measured here and nothing else.
 *
 * Password-protected Office files are not ZIP archives but encrypted OLE containers, and the
 * older .xls and .doc formats are OLE too; both are told apart by signature. Pure: safe for
 * tests.
 */
import { isUtf8 } from "node:buffer";
import { crc32, inflateRawSync } from "node:zlib";

export type ContainerProblem =
  | "password_protected"
  | "legacy_format"
  | "damaged"
  | "unsupported"
  | "too_large"
  | "part_too_large"
  | "too_complex";

export type ContainerLimits = {
  /** What all entries may unpack to together. */
  unpackedBytes: number;
  /** What one part the parser reads as XML may unpack to. */
  partBytes: number;
  /** Tags and attributes (each `<` and `=`) across the parts the parser reads as XML. */
  markup: number;
};

/** How a parser treats the entries of its archive, named as JSZip resolves them, without a leading slash. */
export type PartRules = {
  /** Whether the parser may read the entry as XML or text; those parts are capped and counted. */
  isXml(name: string): boolean;
  /** Whether entries the parser never reads as XML go into the rebuilt archive. */
  keepOtherParts: boolean;
  /** An XML part as the parser should see it: the same buffer when there is nothing to change. */
  rewrite(name: string, content: Buffer): Buffer;
};

export type ContainerCheck = { ok: true; archive: Buffer } | { ok: false; problem: ContainerProblem };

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
/** Traditional and strong encryption. */
const ENCRYPTED_FLAGS = 0x1 | 0x40;
/** Names in the rebuilt archive are UTF-8, checked here. */
const UTF8_FLAG = 0x800;
/** "Version 2.0": stored and deflated entries, nothing newer. */
const ZIP_VERSION = 20;
const LESS_THAN = 0x3c;
const EQUALS = 0x3d;

/** What the central directory says about an entry: the fields JSZip relies on. */
type DirectoryRecord = {
  flags: number;
  method: number;
  /** DOS time and date, kept as they are. */
  modified: number;
  compressedSize: number;
  size: number;
  disk: number;
  localOffset: number;
};

/** An entry found through its local header, as JSZip finds it. */
type LocatedEntry = { record: DirectoryRecord; name: string; start: number; dataStart: number; dataEnd: number };

/** An entry of the rebuilt archive. */
type CleanEntry = { name: Buffer; method: number; modified: number; crc32: number; data: Buffer; size: number };

const refuse = (problem: ContainerProblem): ContainerCheck => ({ ok: false, problem });

/**
 * Refuses the file unless it is a plain ZIP archive laid out as declared, whose entries really
 * unpack within `limits`; otherwise returns the archive rebuilt from those entries alone.
 */
export function checkContainer(bytes: Buffer, limits: ContainerLimits, rules: PartRules): ContainerCheck {
  if (bytes.subarray(0, OLE_SIGNATURE.length).equals(OLE_SIGNATURE)) {
    return refuse(bytes.includes(ENCRYPTED_PACKAGE) ? "password_protected" : "legacy_format");
  }
  const directory = readDirectory(bytes);
  if (typeof directory === "string") return refuse(directory);
  const located = locateEntries(bytes, directory.records, directory.offset);
  if (typeof located === "string") return refuse(located);
  const entries = measureEntries(bytes, located, limits, rules);
  if (typeof entries === "string") return refuse(entries);
  return { ok: true, archive: writeArchive(entries) };
}

/** The central directory's records, which must fill the space between its declared start and the end record. */
function readDirectory(bytes: Buffer): { records: DirectoryRecord[]; offset: number } | ContainerProblem {
  const end = findEndOfDirectory(bytes);
  if (end < 0) return "damaged";
  const disk = bytes.readUInt16LE(end + 4);
  const directoryDisk = bytes.readUInt16LE(end + 6);
  const entriesOnDisk = bytes.readUInt16LE(end + 8);
  const entries = bytes.readUInt16LE(end + 10);
  const size = bytes.readUInt32LE(end + 12);
  const offset = bytes.readUInt32LE(end + 16);
  const commentLength = bytes.readUInt16LE(end + 20);
  // ZIP64 exists for archives past 4 GB or 65,535 entries, far beyond what the reader opens;
  // archives split across disks aren't Office files.
  if ([disk, directoryDisk, entriesOnDisk, entries].includes(ZIP64_COUNT) || size === ZIP64_SIZE || offset === ZIP64_SIZE) {
    return "unsupported";
  }
  if (disk !== 0 || directoryDisk !== 0 || entriesOnDisk !== entries) return "unsupported";
  if (entries > MAX_ENTRIES) return "too_large";
  // JSZip shifts every offset by any difference here (bytes prepended to the archive), so there may be none.
  if (offset + size !== end || end + END_OF_DIRECTORY_SIZE + commentLength !== bytes.length) return "damaged";

  const records: DirectoryRecord[] = [];
  let position = offset;
  // Every record up to the end record is read, as JSZip reads them, so none hides behind the declared count.
  while (position < end) {
    if (records.length === entries || position + DIRECTORY_ENTRY_SIZE > end || bytes.readUInt32LE(position) !== DIRECTORY_ENTRY) {
      return "damaged";
    }
    records.push({
      flags: bytes.readUInt16LE(position + 8),
      method: bytes.readUInt16LE(position + 10),
      modified: bytes.readUInt32LE(position + 12),
      compressedSize: bytes.readUInt32LE(position + 20),
      size: bytes.readUInt32LE(position + 24),
      disk: bytes.readUInt16LE(position + 34),
      localOffset: bytes.readUInt32LE(position + 42),
    });
    const variableLength = bytes.readUInt16LE(position + 28) + bytes.readUInt16LE(position + 30) + bytes.readUInt16LE(position + 32);
    position += DIRECTORY_ENTRY_SIZE + variableLength;
  }
  return position === end && records.length === entries ? { records, offset } : "damaged";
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

/** Finds each entry's name and data through its local header and checks that the entries tile the archive. */
function locateEntries(bytes: Buffer, records: readonly DirectoryRecord[], directoryOffset: number): LocatedEntry[] | ContainerProblem {
  const located: LocatedEntry[] = [];
  const names = new Set<string>();
  for (const record of records) {
    if ((record.flags & ENCRYPTED_FLAGS) !== 0) return "password_protected";
    if (record.method !== STORED && record.method !== DEFLATED) return "unsupported";
    if (record.compressedSize === ZIP64_SIZE || record.size === ZIP64_SIZE || record.localOffset === ZIP64_SIZE || record.disk !== 0) {
      return "unsupported";
    }
    const start = record.localOffset;
    if (start + LOCAL_HEADER_SIZE > directoryOffset || bytes.readUInt32LE(start) !== LOCAL_HEADER) return "damaged";
    const nameStart = start + LOCAL_HEADER_SIZE;
    const nameEnd = nameStart + bytes.readUInt16LE(start + 26);
    const dataStart = nameEnd + bytes.readUInt16LE(start + 28);
    const dataEnd = dataStart + record.compressedSize;
    if (dataEnd > directoryOffset) return "damaged";
    const rawName = bytes.subarray(nameStart, nameEnd);
    const name = isUtf8(rawName) ? resolvedName(rawName.toString("utf8")) : "";
    // Two names that resolve alike are one entry to the parser.
    if (name === "" || names.has(name)) return "damaged";
    names.add(name);
    located.push({ record, name, start, dataStart, dataEnd });
  }
  // The first entry starts the file and none overlaps the next; the gaps left hold data descriptors.
  const byStart = [...located].sort((a, b) => a.start - b.start);
  let previousEnd = 0;
  for (const [index, entry] of byStart.entries()) {
    if (index === 0 ? entry.start !== 0 : entry.start < previousEnd) return "damaged";
    previousEnd = entry.dataEnd;
  }
  return located;
}

/** A name as JSZip stores it ("." and ".." resolved, empty segments dropped) and the parsers look it up, without a leading slash. */
function resolvedName(name: string): string {
  const segments = name.split("/");
  const kept: string[] = [];
  for (const [index, segment] of segments.entries()) {
    if (segment === "." || (segment === "" && index !== 0 && index !== segments.length - 1)) continue;
    if (segment === "..") kept.pop();
    else kept.push(segment);
  }
  return kept.join("/").replace(/^\/+/, "");
}

/** Inflates every entry against the budget and the part limit, and counts the markup of the parts the parser reads. */
function measureEntries(bytes: Buffer, located: readonly LocatedEntry[], limits: ContainerLimits, rules: PartRules): CleanEntry[] | ContainerProblem {
  const entries: CleanEntry[] = [];
  let unpacked = 0;
  let markup = 0;
  for (const { record, name, dataStart, dataEnd } of located) {
    const xml = rules.isXml(name);
    const budget = limits.unpackedBytes - unpacked;
    const partBound = xml && limits.partBytes < budget;
    const maxBytes = partBound ? limits.partBytes : budget;
    const compressed = bytes.subarray(dataStart, dataEnd);
    const content = record.method === STORED ? compressed : inflate(compressed, maxBytes);
    if (content === "damaged") return "damaged";
    if (content === "over_limit" || content.byteLength > maxBytes) return partBound ? "part_too_large" : "too_large";
    unpacked += content.byteLength;
    if (!xml && !rules.keepOtherParts) continue;

    const seen = xml ? rules.rewrite(name, content) : content;
    if (xml) {
      markup += countMarkup(seen);
      if (markup > limits.markup) return "too_complex";
    }
    // A rewritten part is stored as it is: it was within the limits, and deflating it again costs time for nothing.
    const changed = seen !== content;
    entries.push({
      name: Buffer.from(name, "utf8"),
      method: changed ? STORED : record.method,
      modified: record.modified,
      crc32: crc32(seen),
      data: changed ? seen : compressed,
      size: seen.byteLength,
    });
  }
  return entries;
}

/** The inflated entry, stopping as soon as it passes `maxBytes`. */
function inflate(data: Buffer, maxBytes: number): Buffer | "over_limit" | "damaged" {
  try {
    // maxOutputLength must be at least 1; anything inflated past an empty budget fails the size check after.
    return inflateRawSync(data, { maxOutputLength: Math.max(1, maxBytes) });
  } catch (error) {
    const code = error instanceof Error && "code" in error ? error.code : undefined;
    if (code === "ERR_BUFFER_TOO_LARGE") return "over_limit";
    // zlib reports corrupt or truncated streams with Z_* codes (Z_DATA_ERROR, Z_BUF_ERROR).
    if (typeof code === "string" && code.startsWith("Z_")) return "damaged";
    throw error;
  }
}

/** Each `<` opens a tag (or closes one) and each `=` sets an attribute: an upper bound on the nodes a parser builds. */
function countMarkup(content: Buffer): number {
  let count = 0;
  for (let i = 0; i < content.length; i++) {
    const byte = content[i];
    if (byte === LESS_THAN || byte === EQUALS) count++;
  }
  return count;
}

/** A plain archive of the entries: no comments, extra fields or data descriptors, offsets from the first byte. */
function writeArchive(entries: readonly CleanEntry[]): Buffer {
  const files: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const local = Buffer.alloc(LOCAL_HEADER_SIZE);
    local.writeUInt32LE(LOCAL_HEADER, 0);
    local.writeUInt16LE(ZIP_VERSION, 4);
    local.writeUInt16LE(UTF8_FLAG, 6);
    local.writeUInt16LE(entry.method, 8);
    local.writeUInt32LE(entry.modified, 10);
    local.writeUInt32LE(entry.crc32, 14);
    local.writeUInt32LE(entry.data.byteLength, 18);
    local.writeUInt32LE(entry.size, 22);
    local.writeUInt16LE(entry.name.byteLength, 26);

    const central = Buffer.alloc(DIRECTORY_ENTRY_SIZE);
    central.writeUInt32LE(DIRECTORY_ENTRY, 0);
    central.writeUInt16LE(ZIP_VERSION, 4);
    central.writeUInt16LE(ZIP_VERSION, 6);
    central.writeUInt16LE(UTF8_FLAG, 8);
    central.writeUInt16LE(entry.method, 10);
    central.writeUInt32LE(entry.modified, 12);
    central.writeUInt32LE(entry.crc32, 16);
    central.writeUInt32LE(entry.data.byteLength, 20);
    central.writeUInt32LE(entry.size, 24);
    central.writeUInt16LE(entry.name.byteLength, 28);
    central.writeUInt32LE(offset, 42);

    files.push(local, entry.name, entry.data);
    directory.push(central, entry.name);
    offset += LOCAL_HEADER_SIZE + entry.name.byteLength + entry.data.byteLength;
  }
  const directoryBytes = Buffer.concat(directory);
  const end = Buffer.alloc(END_OF_DIRECTORY_SIZE);
  end.writeUInt32LE(END_OF_DIRECTORY, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directoryBytes.byteLength, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...files, directoryBytes, end]);
}
