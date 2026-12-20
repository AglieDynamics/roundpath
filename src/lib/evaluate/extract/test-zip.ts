/**
 * Test fixtures: ZIP archives written byte by byte, so tests can build the hostile layouts a
 * writer library refuses to produce, and minimal Excel and Word files around hand-written XML.
 * The bombs in the tests stay small: they deflate to kilobytes and unpack to a few megabytes
 * at most. Imported by tests only.
 */
import { deflateRawSync } from "node:zlib";

export type ZipEntry = {
  name: string;
  data: Buffer;
  /** 0 stored, 8 deflated; anything else is a method the guard doesn't open. */
  method?: number;
  flags?: number;
  /** What the headers claim the entry unpacks to; the guard must not trust it. */
  declaredSize?: number;
  /** The name in the local header when it differs from the directory's (JSZip reads this one). */
  localName?: string;
};

export type ZipLayout = {
  /** The entry count the end record declares, when it lies. */
  declaredEntries?: number;
  /** Extra directory records pointing at the first entry's data: the overlapping-entries trick. */
  repeatFirst?: number;
  /** Bytes before the first entry; `shiftOffsets` moves every offset past them. */
  prepend?: Buffer;
  shiftOffsets?: boolean;
  comment?: Buffer;
};

export function zip(entries: readonly ZipEntry[], layout: ZipLayout = {}): Buffer {
  const prepend = layout.prepend ?? Buffer.alloc(0);
  const base = layout.shiftOffsets ? prepend.length : 0;
  const files: Buffer[] = [];
  const records: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const method = entry.method ?? 8;
    const body = method === 8 ? deflateRawSync(entry.data) : entry.data;
    const name = Buffer.from(entry.name);
    const localName = Buffer.from(entry.localName ?? entry.name);
    const size = entry.declaredSize ?? entry.data.length;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(entry.flags ?? 0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(localName.length, 26);
    files.push(local, localName, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(entry.flags ?? 0, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(size, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(base + offset, 42);
    records.push(Buffer.concat([central, name]));
    offset += local.length + localName.length + body.length;
  }
  const first = records[0];
  if (first) for (let i = 0; i < (layout.repeatFirst ?? 0); i++) records.push(first);

  const directory = Buffer.concat(records);
  const comment = layout.comment ?? Buffer.alloc(0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(layout.declaredEntries ?? records.length, 8);
  end.writeUInt16LE(layout.declaredEntries ?? records.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(base + offset, 16);
  end.writeUInt16LE(comment.length, 20);
  return Buffer.concat([prepend, ...files, directory, end, comment]);
}

/** The entry names in an archive's central directory, in order. */
export function entryNames(archive: Buffer): string[] {
  const end = archive.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const names: string[] = [];
  let position = archive.readUInt32LE(end + 16);
  for (let i = 0; i < archive.readUInt16LE(end + 10); i++) {
    const nameLength = archive.readUInt16LE(position + 28);
    names.push(archive.subarray(position + 46, position + 46 + nameLength).toString("utf8"));
    position += 46 + nameLength + archive.readUInt16LE(position + 30) + archive.readUInt16LE(position + 32);
  }
  return names;
}

const RELATIONSHIPS = "http://schemas.openxmlformats.org/package/2006/relationships";
const OFFICE_RELATIONSHIP = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const SPREADSHEET = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const WORDPROCESSING = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

const relationships = (targets: readonly { type: string; target: string }[]) =>
  `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${RELATIONSHIPS}">${targets
    .map((r, i) => `<Relationship Id="rId${i + 1}" Type="${OFFICE_RELATIONSHIP}/${r.type}" Target="${r.target}"/>`)
    .join("")}</Relationships>`;

const xmlEntry = (name: string, xml: string): ZipEntry => ({ name, data: Buffer.from(xml) });

/** A one-sheet workbook ("Data"): `sheetData` holds the rows, `afterSheetData` what follows them, `workbook` what follows the sheets list. */
export function xlsxFile(parts: { sheetData: string; afterSheetData?: string; sharedStrings?: readonly string[]; workbook?: string }): Buffer {
  const strings = parts.sharedStrings ?? [];
  return zip([
    xmlEntry("_rels/.rels", relationships([{ type: "officeDocument", target: "xl/workbook.xml" }])),
    xmlEntry(
      "xl/workbook.xml",
      `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${SPREADSHEET}" xmlns:r="${OFFICE_RELATIONSHIP}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets>${parts.workbook ?? ""}</workbook>`,
    ),
    xmlEntry(
      "xl/_rels/workbook.xml.rels",
      relationships([
        { type: "worksheet", target: "worksheets/sheet1.xml" },
        { type: "sharedStrings", target: "sharedStrings.xml" },
      ]),
    ),
    xmlEntry(
      "xl/sharedStrings.xml",
      `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="${SPREADSHEET}" count="${strings.length}" uniqueCount="${strings.length}">${strings
        .map((s) => `<si><t xml:space="preserve">${s}</t></si>`)
        .join("")}</sst>`,
    ),
    xmlEntry(
      "xl/worksheets/sheet1.xml",
      `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${SPREADSHEET}"><sheetData>${parts.sheetData}</sheetData>${parts.afterSheetData ?? ""}</worksheet>`,
    ),
  ]);
}

/** A Word document whose body is `body`, kept in `mainPart` (named so by the relationships). */
export function docxFile(body: string, mainPart = "word/document.xml"): Buffer {
  return zip([
    xmlEntry(
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/${mainPart}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    ),
    xmlEntry("_rels/.rels", relationships([{ type: "officeDocument", target: mainPart }])),
    xmlEntry(mainPart, `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="${WORDPROCESSING}"><w:body>${body}</w:body></w:document>`),
  ]);
}
