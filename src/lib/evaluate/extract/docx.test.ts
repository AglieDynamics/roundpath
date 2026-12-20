import { Document, HeadingLevel, ImageRun, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from "docx";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { DOCUMENT_LIMITS } from "./docx";
import { OFFICE_LIMITS } from "./limits";
import { parseOfficeFile } from "./parse";
import { notReadReason } from "./reasons";
import { docxFile } from "./test-zip";
import type { Extraction } from "./types";

/** A 1×1 PNG. */
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

function docx(children: (Paragraph | Table)[]): Promise<Buffer> {
  return Packer.toBuffer(new Document({ sections: [{ children }] }));
}

function read(extraction: Extraction) {
  if (!extraction.readable) throw new Error(`Expected the document to be read: ${extraction.reason}`);
  return extraction;
}

const cell = (text: string) => new TableCell({ children: [new Paragraph(text)] });

describe("Word reader", () => {
  it("reads one block per paragraph with text, numbered in order, table cells included", async () => {
    const bytes = await docx([
      new Paragraph({ text: "Business plan", heading: HeadingLevel.HEADING_1 }),
      new Paragraph({ children: [new TextRun("We sell to "), new TextRun({ text: "40 clinics", bold: true }), new TextRun(".")] }),
      new Paragraph(""),
      new Paragraph("Revenue was\tEUR 985k in 2025."),
      new Table({ rows: [new TableRow({ children: [cell("Use of funds"), cell("Share")] }), new TableRow({ children: [cell("Product"), cell("40%")] })] }),
    ]);

    const result = read(await parseOfficeFile("docx", bytes));
    expect(result.blocks).toEqual([
      { text: "Business plan", anchor: { kind: "paragraph", paragraph: 1 } },
      { text: "We sell to 40 clinics.", anchor: { kind: "paragraph", paragraph: 2 } },
      { text: "Revenue was EUR 985k in 2025.", anchor: { kind: "paragraph", paragraph: 3 } },
      { text: "Use of funds", anchor: { kind: "paragraph", paragraph: 4 } },
      { text: "Share", anchor: { kind: "paragraph", paragraph: 5 } },
      { text: "Product", anchor: { kind: "paragraph", paragraph: 6 } },
      { text: "40%", anchor: { kind: "paragraph", paragraph: 7 } },
    ]);
    expect(result.omitted).toEqual([]);
    expect(result.context).toBe("A Word document, one paragraph per passage, in order. Table cells are separate paragraphs, row by row.");
  });

  it("cuts runaway paragraphs and lists the paragraphs past the document limit", async () => {
    const paragraph = "z".repeat(1000);
    const count = DOCUMENT_LIMITS.charsPerDocument / paragraph.length + 100;
    const bytes = await docx([
      new Paragraph("w".repeat(DOCUMENT_LIMITS.charsPerParagraph + 10)),
      ...Array.from({ length: count }, () => new Paragraph(paragraph)),
    ]);

    const result = read(await parseOfficeFile("docx", bytes));
    expect(result.blocks[0]?.text).toBe(`${"w".repeat(DOCUMENT_LIMITS.charsPerParagraph)}…`);
    const total = result.blocks.reduce((n, b) => n + b.text.length, 0);
    expect(total).toBeLessThanOrEqual(DOCUMENT_LIMITS.charsPerDocument);
    // The cut first paragraph takes 10,001 characters, so 289 of the 1,000-character ones fit.
    expect(result.blocks).toHaveLength(290);
    expect(result.omitted).toEqual([`Paragraphs 291 to ${count + 1}, over the reader’s limit of 300,000 characters a document.`]);
    expect(result.context).toContain(`Left out: Paragraphs 291 to ${count + 1}`);
  });

  it("reads the text of a document with images, which never reach the parser", async () => {
    const bytes = await docx([
      new Paragraph("Our clinic network"),
      new Paragraph({ children: [new ImageRun({ type: "png", data: PIXEL, transformation: { width: 10, height: 10 } })] }),
      new Paragraph("Map above"),
    ]);
    expect(read(await parseOfficeFile("docx", bytes)).blocks.map((b) => b.text)).toEqual(["Our clinic network", "Map above"]);
  });

  it("refuses a document whose markup would exhaust the parser, before parsing it", async () => {
    // About 16 million empty paragraphs once made the parser's DOM run out of memory; this is just past the cap.
    const bytes = docxFile("<w:p/>".repeat(OFFICE_LIMITS.docx.markup));
    expect(bytes.length).toBeLessThan(16 * 1024);
    expect(await parseOfficeFile("docx", bytes)).toEqual({ readable: false, reason: notReadReason("docx", "too_complex") });
  });

  it("keeps the parser to XML parts, even when the relationships point it elsewhere", async () => {
    // Parts that aren't XML by name aren't capped or counted, so the parser must never open one.
    const body = "<w:p><w:r><w:t>Hidden</w:t></w:r></w:p>";
    expect(read(await parseOfficeFile("docx", docxFile(body, "word/body.xml"))).blocks.map((b) => b.text)).toEqual(["Hidden"]);
    expect(await parseOfficeFile("docx", docxFile(body, "word/media/image1.png"))).toMatchObject({
      readable: false,
      reason: notReadReason("docx", "damaged"),
    });
  });

  it("says so when the document has no text", async () => {
    const bytes = await docx([new Paragraph(""), new Paragraph("   ")]);
    expect(await parseOfficeFile("docx", bytes)).toEqual({ readable: false, reason: "The document has no text." });
  });

  it("turns a file that isn't a Word document into a reason, keeping the parser's error", async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet("P&L").addRow(["Revenue", 985]);
    const result = await parseOfficeFile("docx", Buffer.from(await workbook.xlsx.writeBuffer()));
    expect(result).toMatchObject({ readable: false, reason: notReadReason("docx", "damaged") });
    expect(result.readable === false && result.cause instanceof Error).toBe(true);
  });
});
