import { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from "docx";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { DOCUMENT_LIMITS } from "./docx";
import { extractOfficeFile, notReadReason } from "./index";
import type { Extraction } from "./types";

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

    const result = read(await extractOfficeFile("docx", bytes));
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

    const result = read(await extractOfficeFile("docx", bytes));
    expect(result.blocks[0]?.text).toBe(`${"w".repeat(DOCUMENT_LIMITS.charsPerParagraph)}…`);
    const total = result.blocks.reduce((n, b) => n + b.text.length, 0);
    expect(total).toBeLessThanOrEqual(DOCUMENT_LIMITS.charsPerDocument);
    // The cut first paragraph takes 10,001 characters, so 289 of the 1,000-character ones fit.
    expect(result.blocks).toHaveLength(290);
    expect(result.omitted).toEqual([`Paragraphs 291 to ${count + 1}, over the reader’s limit of 300,000 characters a document.`]);
    expect(result.context).toContain(`Left out: Paragraphs 291 to ${count + 1}`);
  });

  it("says so when the document has no text", async () => {
    const bytes = await docx([new Paragraph(""), new Paragraph("   ")]);
    expect(await extractOfficeFile("docx", bytes)).toEqual({ readable: false, reason: "The document has no text." });
  });

  it("turns a file that isn't a Word document into a reason, keeping the parser's error", async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet("P&L").addRow(["Revenue", 985]);
    const result = await extractOfficeFile("docx", Buffer.from(await workbook.xlsx.writeBuffer()));
    expect(result).toMatchObject({ readable: false, reason: notReadReason("docx", "damaged") });
    expect(result.readable === false && result.cause instanceof Error).toBe(true);
  });
});
