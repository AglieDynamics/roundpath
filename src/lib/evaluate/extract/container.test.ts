import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { checkContainer, MAX_ENTRIES, type ContainerCheck, type ContainerLimits, type PartRules } from "./container";
import { entryNames, zip } from "./test-zip";

const KB = 1024;

/** Every entry is XML unless its name says media; nothing is rewritten. */
const PARTS: PartRules = { isXml: (name) => !name.startsWith("media/"), keepOtherParts: true, rewrite: (_name, content) => content };

const limits = (unpackedBytes: number, overrides: Partial<ContainerLimits> = {}): ContainerLimits => ({
  unpackedBytes,
  partBytes: unpackedBytes,
  markup: Number.MAX_SAFE_INTEGER,
  ...overrides,
});

const check = (bytes: Buffer, unpackedBytes: number, overrides: Partial<ContainerLimits> = {}, rules: PartRules = PARTS) =>
  checkContainer(bytes, limits(unpackedBytes, overrides), rules);

const refused = (problem: string) => ({ ok: false, problem });

function archiveOf(result: ContainerCheck): Buffer {
  if (!result.ok) throw new Error(`Expected the archive to pass: ${result.problem}`);
  return result.archive;
}

/** The start of an OLE compound file, the container of encrypted Office files and of .xls and .doc. */
function ole(streamName: string): Buffer {
  return Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(504), Buffer.from(streamName, "utf16le")]);
}

describe("Office file guard", () => {
  it("passes a real workbook within the budget, rebuilt so the parser still reads it", async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet("P&L").addRow(["Revenue", 985]);
    const archive = archiveOf(check(Buffer.from(await workbook.xlsx.writeBuffer()), 1024 * KB));

    const reread = new ExcelJS.Workbook();
    await reread.xlsx.load(new Uint8Array(archive).buffer);
    expect(reread.getWorksheet("P&L")?.getRow(1).values).toEqual([undefined, "Revenue", 985]);
  });

  it("measures what entries really unpack to, whatever the headers claim", () => {
    const bomb = zip([{ name: "xl/worksheets/sheet1.xml", data: Buffer.alloc(64 * KB), declaredSize: 10 }]);
    expect(bomb.length).toBeLessThan(KB);
    expect(check(bomb, 32 * KB)).toEqual(refused("too_large"));
    expect(check(bomb, 64 * KB).ok).toBe(true);
  });

  it("reads every directory record, whatever count the end record declares", () => {
    // Declaring no entries used to skip the check while the parser still unpacked them all.
    const media = Array.from({ length: 5 }, (_, i) => ({ name: `xl/media/image${i}.png`, data: Buffer.alloc(200 * KB) }));
    expect(check(zip(media), 1024 * KB).ok).toBe(true);
    expect(check(zip(media, { declaredEntries: 0 }), 512 * KB)).toEqual(refused("damaged"));
    expect(check(zip(media, { declaredEntries: 4 }), 2048 * KB)).toEqual(refused("damaged"));
  });

  it("refuses bytes before the archive, which the parser would skip by shifting every offset", () => {
    const sound = [{ name: "a.xml", data: Buffer.from("<a/>") }];
    expect(check(zip(sound, { prepend: Buffer.alloc(64) }), KB)).toEqual(refused("damaged"));
    expect(check(zip(sound, { prepend: Buffer.alloc(64), shiftOffsets: true }), KB)).toEqual(refused("damaged"));
    // The directory must end exactly where the end record starts, and the comment end the file.
    const archive = zip(sound, { comment: Buffer.from("saved by a tool") });
    expect(check(archive, KB).ok).toBe(true);
    expect(check(Buffer.concat([archive, Buffer.from("trailing")]), KB)).toEqual(refused("damaged"));
  });

  it("refuses names that resolve to the same entry for the parser", () => {
    const entry = (name: string) => ({ name, data: Buffer.from("<a/>") });
    expect(check(zip([entry("xl/a.xml"), entry("xl/b.xml")]), KB).ok).toBe(true);
    for (const twin of ["xl/a.xml", "xl/./a.xml", "/xl/a.xml", "xl//a.xml", "xl/sub/../a.xml"]) {
      expect(check(zip([entry("xl/a.xml"), entry(twin)]), KB)).toEqual(refused("damaged"));
    }
    // JSZip takes the name from the local header, so that is the one compared.
    expect(check(zip([entry("xl/a.xml"), { ...entry("xl/b.xml"), localName: "xl/a.xml" }]), KB)).toEqual(refused("damaged"));
    // A name that isn't UTF-8 could decode to anything.
    const invalid = zip([entry("xl/a.xml")]);
    invalid[30] = 0xff;
    expect(check(invalid, KB)).toEqual(refused("damaged"));
  });

  it("refuses entries that share data", () => {
    const overlapping = zip([{ name: "a.xml", data: Buffer.alloc(10 * KB) }], { repeatFirst: 9 });
    expect(check(overlapping, 1024 * KB)).toEqual(refused("damaged"));
  });

  it("hands the parser a clean archive of exactly the entries it measured", () => {
    const archive = archiveOf(
      check(zip([{ name: "./xl/a.xml", data: Buffer.from("<a/>") }, { name: "xl/b.xml", data: Buffer.from("<b/>"), method: 0 }], { comment: Buffer.from("note") }), KB),
    );
    expect(entryNames(archive)).toEqual(["xl/a.xml", "xl/b.xml"]);
    // Nothing after the end record: no comment.
    expect(archive.readUInt16LE(archive.length - 2)).toBe(0);
    // Checking the clean copy again gives it back unchanged.
    expect(archiveOf(check(archive, KB))).toEqual(archive);
  });

  it("caps each XML part and the markup the parser turns into objects", () => {
    const sheet = { name: "xl/worksheets/sheet1.xml", data: Buffer.from("<row/>".repeat(1000)) };
    const image = { name: "media/image1.png", data: Buffer.alloc(8 * KB, 0x3c) };
    expect(check(zip([sheet, image]), 64 * KB, { partBytes: 6000, markup: 1000 }).ok).toBe(true);
    expect(check(zip([sheet]), 64 * KB, { partBytes: 5999 })).toEqual(refused("part_too_large"));
    expect(check(zip([sheet]), 64 * KB, { markup: 999 })).toEqual(refused("too_complex"));
    // The total still counts media, and the budget binds before the part limit when it is smaller.
    expect(check(zip([sheet, image]), 10 * KB, { partBytes: 6000 })).toEqual(refused("too_large"));
    expect(check(zip([sheet]), 5 * KB, { partBytes: 6000 })).toEqual(refused("too_large"));
  });

  it("drops the parts a parser never reads when it says so, and passes the rewritten parts on", () => {
    const rules: PartRules = {
      isXml: (name) => name.endsWith(".xml"),
      keepOtherParts: false,
      rewrite: (_name, content) => (content.includes("<secret") ? Buffer.from("<public/>") : content),
    };
    const archive = archiveOf(
      check(zip([{ name: "a.xml", data: Buffer.from("<secret/>") }, { name: "image.png", data: Buffer.alloc(KB) }]), 4 * KB, {}, rules),
    );
    expect(entryNames(archive)).toEqual(["a.xml"]);
    expect(archive.includes("<public/>")).toBe(true);
    expect(archive.includes("<secret")).toBe(false);
  });

  it("refuses archives with more entries than any Office file has", () => {
    const many = zip([{ name: "a.xml", data: Buffer.from("x"), method: 0 }], { repeatFirst: MAX_ENTRIES });
    expect(check(many, 1024 * KB)).toEqual(refused("too_large"));
  });

  it("recognises password-protected and older Office files", () => {
    expect(check(ole("EncryptedPackage"), 1024 * KB)).toEqual(refused("password_protected"));
    expect(check(ole("Workbook"), 1024 * KB)).toEqual(refused("legacy_format"));
    expect(check(zip([{ name: "a.xml", data: Buffer.from("x"), flags: 0x1 }]), 1024 * KB)).toEqual(refused("password_protected"));
  });

  it("refuses compression methods the parsers can't open and ZIP64 archives", () => {
    expect(check(zip([{ name: "a.xml", data: Buffer.from("x"), method: 12 }]), 1024 * KB)).toEqual(refused("unsupported"));
    const zip64 = zip([{ name: "a.xml", data: Buffer.from("x") }]);
    zip64.writeUInt32LE(0xffffffff, zip64.length - 6);
    expect(check(zip64, 1024 * KB)).toEqual(refused("unsupported"));
  });

  it("calls anything else that isn't a sound archive damaged", () => {
    const sound = zip([{ name: "a.xml", data: Buffer.from("<a/>") }]);
    expect(check(sound, KB).ok).toBe(true);
    expect(check(Buffer.from("not a zip"), KB)).toEqual(refused("damaged"));
    expect(check(Buffer.alloc(0), KB)).toEqual(refused("damaged"));
    // The directory points past the data it describes.
    expect(check(Buffer.concat([sound.subarray(0, 20), sound.subarray(sound.length - 70)]), KB)).toEqual(refused("damaged"));
    // Stored as deflated, but the bytes aren't a deflate stream.
    const garbage = zip([{ name: "a.xml", data: Buffer.from([0xff, 0xff, 0xff, 0xff]), method: 0 }]);
    garbage.writeUInt16LE(8, 8);
    garbage.writeUInt16LE(8, garbage.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 10);
    expect(check(garbage, KB)).toEqual(refused("damaged"));
  });
});
