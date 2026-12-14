import { deflateRawSync } from "node:zlib";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { checkContainer, MAX_ENTRIES } from "./container";

type Entry = {
  name: string;
  data: Buffer;
  /** 0 stored, 8 deflated; anything else is a method the guard doesn't open. */
  method?: number;
  flags?: number;
  /** What the headers claim the entry unpacks to; the guard must not trust it. */
  declaredSize?: number;
};

/**
 * A ZIP archive written byte by byte, so tests can build the hostile files a writer library
 * refuses to produce. `repeat` adds that many extra directory entries pointing at the first
 * entry's data, the overlapping-entries trick.
 */
function zip(entries: readonly Entry[], repeat = 0): Buffer {
  const locals: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  const records: { header: Buffer; offset: number }[] = [];
  for (const entry of entries) {
    const method = entry.method ?? 8;
    const body = method === 8 ? deflateRawSync(entry.data) : entry.data;
    const name = Buffer.from(entry.name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(entry.flags ?? 0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(entry.declaredSize ?? entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(entry.flags ?? 0, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(entry.declaredSize ?? entry.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    records.push({ header: Buffer.concat([central, name]), offset });
    offset += local.length + name.length + body.length;
  }
  for (const record of records) directory.push(record.header);
  for (let i = 0; i < repeat; i++) directory.push(records[0]!.header);

  const directoryBytes = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(directory.length, 8);
  end.writeUInt16LE(directory.length, 10);
  end.writeUInt32LE(directoryBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directoryBytes, end]);
}

/** The start of an OLE compound file, the container of encrypted Office files and of .xls and .doc. */
function ole(streamName: string): Buffer {
  return Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(504), Buffer.from(streamName, "utf16le")]);
}

const KB = 1024;

describe("Office file guard", () => {
  it("passes a real workbook within the budget", async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet("P&L").addRow(["Revenue", 985]);
    const bytes = Buffer.from(await workbook.xlsx.writeBuffer());
    expect(checkContainer(bytes, 1024 * KB)).toEqual({ ok: true });
  });

  it("measures what entries really unpack to, whatever the headers claim", () => {
    const bomb = zip([{ name: "xl/worksheets/sheet1.xml", data: Buffer.alloc(64 * KB), declaredSize: 10 }]);
    expect(bomb.length).toBeLessThan(KB);
    expect(checkContainer(bomb, 32 * KB)).toEqual({ ok: false, problem: "too_large" });
    expect(checkContainer(bomb, 64 * KB)).toEqual({ ok: true });
  });

  it("counts every directory entry, even ones that share data", () => {
    const overlapping = zip([{ name: "a.xml", data: Buffer.alloc(10 * KB) }], 9);
    expect(checkContainer(overlapping, 99 * KB)).toEqual({ ok: false, problem: "too_large" });
    expect(checkContainer(overlapping, 100 * KB)).toEqual({ ok: true });
  });

  it("refuses archives with more entries than any Office file has", () => {
    const many = zip([{ name: "a.xml", data: Buffer.from("x"), method: 0 }], MAX_ENTRIES);
    expect(checkContainer(many, 1024 * KB)).toEqual({ ok: false, problem: "too_large" });
  });

  it("recognises password-protected and older Office files", () => {
    expect(checkContainer(ole("EncryptedPackage"), 1024 * KB)).toEqual({ ok: false, problem: "password_protected" });
    expect(checkContainer(ole("Workbook"), 1024 * KB)).toEqual({ ok: false, problem: "legacy_format" });
    expect(checkContainer(zip([{ name: "a.xml", data: Buffer.from("x"), flags: 0x1 }]), 1024 * KB)).toEqual({
      ok: false,
      problem: "password_protected",
    });
  });

  it("refuses compression methods the parsers can't open", () => {
    expect(checkContainer(zip([{ name: "a.xml", data: Buffer.from("x"), method: 12 }]), 1024 * KB)).toEqual({
      ok: false,
      problem: "unsupported",
    });
  });

  it("calls anything else that isn't a sound archive damaged", () => {
    const sound = zip([{ name: "a.xml", data: Buffer.from("<a/>") }]);
    expect(checkContainer(sound, KB)).toEqual({ ok: true });
    expect(checkContainer(Buffer.from("not a zip"), KB)).toEqual({ ok: false, problem: "damaged" });
    expect(checkContainer(Buffer.alloc(0), KB)).toEqual({ ok: false, problem: "damaged" });
    // The directory points past the data it describes.
    expect(checkContainer(Buffer.concat([sound.subarray(0, 20), sound.subarray(sound.length - 70)]), KB)).toEqual({
      ok: false,
      problem: "damaged",
    });
    // Stored as deflated, but the bytes aren't a deflate stream.
    const garbage = zip([{ name: "a.xml", data: Buffer.from([0xff, 0xff, 0xff, 0xff]), method: 0 }]);
    garbage.writeUInt16LE(8, 8);
    garbage.writeUInt16LE(8, garbage.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 10);
    expect(checkContainer(garbage, KB)).toEqual({ ok: false, problem: "damaged" });
  });
});
