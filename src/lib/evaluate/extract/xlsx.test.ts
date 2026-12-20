import ExcelJS from "exceljs";
import type { Workbook } from "exceljs";
import { describe, expect, it } from "vitest";
import { checkContainer } from "./container";
import { OFFICE_LIMITS } from "./limits";
import { parseOfficeFile } from "./parse";
import { notReadReason } from "./reasons";
import { entryNames, xlsxFile } from "./test-zip";
import type { Extraction } from "./types";
import { columnName, WORKBOOK_LIMITS, WORKBOOK_PARTS } from "./xlsx";

async function xlsx(build: (workbook: Workbook) => void): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  build(workbook);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

function read(extraction: Extraction) {
  if (!extraction.readable) throw new Error(`Expected the workbook to be read: ${extraction.reason}`);
  return extraction;
}

describe("Excel reader", () => {
  it("reads each sheet row by row, with saved formula results, percentages and dates", async () => {
    const bytes = await xlsx((workbook) => {
      const pl = workbook.addWorksheet("P&L");
      pl.addRow(["Line", "FY2026", "FY2027"]);
      pl.addRow(["Revenue", 985, 1840]);
      pl.addRow(["Gross margin", 0.65, 0.705]);
      pl.getCell("B3").numFmt = "0%";
      pl.getCell("C3").numFmt = "0.0%";
      pl.addRow(["Opex", { formula: "B2*0.5", result: 492.5 }, { formula: "C2*0.5" }]);
      pl.addRow(["First close", new Date(Date.UTC(2026, 2, 31))]);
      pl.getCell("B5").numFmt = "dd/mm/yyyy";

      const assumptions = workbook.addWorksheet("Assumptions", { state: "hidden" });
      assumptions.getCell("B2").value = "Monthly churn";
      assumptions.getCell("C2").value = 0.03;
      assumptions.getCell("C2").numFmt = "0.0%";
      assumptions.mergeCells("B4:D4");
      assumptions.getCell("B4").value = "Pricing |  per\nseat";
    });

    const result = read(await parseOfficeFile("xlsx", bytes));
    expect(result.omitted).toEqual([]);
    expect(result.blocks).toEqual([
      { text: "Sheet P&L: used range A1:C5; rows list columns A to C.", anchor: { kind: "sheet", sheet: "P&L", row: null } },
      { text: "Row 1: Line | FY2026 | FY2027", anchor: { kind: "sheet", sheet: "P&L", row: 1 } },
      { text: "Row 2: Revenue | 985 | 1840", anchor: { kind: "sheet", sheet: "P&L", row: 2 } },
      { text: "Row 3: Gross margin | 65% | 70.5%", anchor: { kind: "sheet", sheet: "P&L", row: 3 } },
      { text: "Row 4: Opex | 492.5 | =C2*0.5 (not calculated)", anchor: { kind: "sheet", sheet: "P&L", row: 4 } },
      { text: "Row 5: First close | 2026-03-31", anchor: { kind: "sheet", sheet: "P&L", row: 5 } },
      {
        text: "Sheet Assumptions (hidden): used range B2:C4; rows list columns B to C.",
        anchor: { kind: "sheet", sheet: "Assumptions", row: null },
      },
      { text: "Row 2: Monthly churn | 3%", anchor: { kind: "sheet", sheet: "Assumptions", row: 2 } },
      // The merged range's value appears once, in its first cell.
      { text: "Row 4: Pricing \\| per seat", anchor: { kind: "sheet", sheet: "Assumptions", row: 4 } },
    ]);
    expect(result.context).toContain("Formula cells show the result saved in the file.");
    expect(result.context).not.toContain("Left out");
  });

  it("lists the rows and columns past the per-sheet limits", async () => {
    const bytes = await xlsx((workbook) => {
      const data = workbook.addWorksheet("Data");
      for (let i = 1; i <= 600; i++) data.addRow([`Customer ${i}`, i * 2]);
      const wide = workbook.addWorksheet("Wide");
      wide.addRow(Array.from({ length: 120 }, (_, i) => i + 1));
    });

    const result = read(await parseOfficeFile("xlsx", bytes));
    const dataRows = result.blocks.filter((b) => b.anchor.kind === "sheet" && b.anchor.sheet === "Data" && b.anchor.row !== null);
    expect(dataRows).toHaveLength(WORKBOOK_LIMITS.rowsPerSheet);
    expect(dataRows.at(-1)).toEqual({ text: "Row 500: Customer 500 | 1000", anchor: { kind: "sheet", sheet: "Data", row: 500 } });

    const wideRow = result.blocks.find((b) => b.anchor.kind === "sheet" && b.anchor.sheet === "Wide" && b.anchor.row === 1);
    expect(wideRow?.text.split(" | ")).toHaveLength(WORKBOOK_LIMITS.columnsPerSheet);
    expect(wideRow?.text.endsWith("| 100")).toBe(true);

    expect(result.omitted).toEqual([
      "Rows 501 to 600 of sheet Data, over the reader’s limit of 500 rows a sheet.",
      "Columns CW to DP of sheet Wide, over the reader’s limit of 100 columns a sheet.",
    ]);
    expect(result.context).toContain(
      "Left out: Rows 501 to 600 of sheet Data, over the reader’s limit of 500 rows a sheet. Columns CW to DP of sheet Wide",
    );
  });

  it("caps characters per sheet and per workbook, and lists the sheets it never reached", async () => {
    const text = "x".repeat(WORKBOOK_LIMITS.charsPerCell);
    const bytes = await xlsx((workbook) => {
      for (let s = 1; s <= 8; s++) {
        const sheet = workbook.addWorksheet(`S${s}`);
        for (let r = 1; r <= 70; r++) sheet.addRow([text]);
      }
    });

    const result = read(await parseOfficeFile("xlsx", bytes));
    const chars = (sheet: string) =>
      result.blocks.filter((b) => b.anchor.kind === "sheet" && b.anchor.sheet === sheet).reduce((n, b) => n + b.text.length, 0);
    for (const sheet of ["S1", "S2", "S3", "S4", "S5"]) expect(chars(sheet)).toBeLessThanOrEqual(WORKBOOK_LIMITS.charsPerSheet);
    expect(result.blocks.reduce((n, b) => n + b.text.length, 0)).toBeLessThanOrEqual(WORKBOOK_LIMITS.charsPerWorkbook);
    expect(chars("S6")).toBe(0);

    expect(result.omitted).toHaveLength(6);
    for (const [i, note] of result.omitted.slice(0, 4).entries()) {
      expect(note).toMatch(new RegExp(`^Rows \\d+ to 70 of sheet S${i + 1}, over the reader’s limit of 60,000 characters a sheet\\.$`));
    }
    expect(result.omitted[4]).toMatch(/^Rows \d+ to 70 of sheet S5, over the reader’s limit of 250,000 characters a workbook\.$/);
    expect(result.omitted[5]).toBe("Sheets S6, S7, S8, over the reader’s limit of 250,000 characters a workbook.");
  });

  it("cuts very long cells", async () => {
    const bytes = await xlsx((workbook) => {
      workbook.addWorksheet("Notes").addRow(["y".repeat(WORKBOOK_LIMITS.charsPerCell + 50)]);
    });
    const row = read(await parseOfficeFile("xlsx", bytes)).blocks[1];
    expect(row?.text).toBe(`Row 1: ${"y".repeat(WORKBOOK_LIMITS.charsPerCell)}…`);
  });

  it("says so when the workbook has no values", async () => {
    const bytes = await xlsx((workbook) => {
      workbook.addWorksheet("Empty").getCell("A1").numFmt = "0%";
    });
    expect(await parseOfficeFile("xlsx", bytes)).toEqual({ readable: false, reason: "The workbook has no values." });
  });

  it("turns damaged files into a reason instead of throwing", async () => {
    const good = await xlsx((workbook) => {
      workbook.addWorksheet("P&L").addRow(["Revenue", 985]);
    });
    expect(await parseOfficeFile("xlsx", good.subarray(0, good.length - 40))).toEqual({
      readable: false,
      reason: notReadReason("xlsx", "damaged"),
    });
    expect(await parseOfficeFile("xlsx", Buffer.from("Revenue,985\n"))).toEqual({ readable: false, reason: notReadReason("xlsx", "damaged") });
  });

  it("hides the ranges ExcelJS would expand cell by cell, so a few bytes can't ask for billions of cells", async () => {
    const everything = "A1:XFD1048576";
    const bytes = xlsxFile({
      sheetData: `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>985</v></c></row>`,
      afterSheetData: `<cols><col min="1" max="2000000000" width="12"/></cols><mergeCells count="1"><mergeCell ref="${everything}"/></mergeCells><dataValidations count="1"><dataValidation type="whole" sqref="${everything}"><formula1>1</formula1></dataValidation></dataValidations>`,
      sharedStrings: ["Revenue"],
      workbook: `<definedNames><definedName name="Everything">Data!$A$1:$XFD$1048576</definedName></definedNames>`,
    });
    expect(bytes.length).toBeLessThan(4 * 1024);

    // Checked first, because parsing the file as it was can abort the whole test process.
    const check = checkContainer(bytes, OFFICE_LIMITS.xlsx, WORKBOOK_PARTS);
    if (!check.ok) throw new Error(`Expected the workbook to pass the container check: ${check.problem}`);
    expect(entryNames(check.archive)).toContain("xl/worksheets/sheet1.xml");
    for (const element of ["<cols", "<mergeCells", "<dataValidations", "<definedNames", "</mergeCells"]) {
      expect(check.archive.includes(element)).toBe(false);
    }

    const result = read(await parseOfficeFile("xlsx", bytes));
    expect(result.blocks.map((b) => b.text)).toEqual(["Sheet Data: used range A1:B1; rows list columns A to B.", "Row 1: Revenue | 985"]);
  });

  it("reads a long shared string in thousands of cells as cheaply as a short one", async () => {
    // Every cell refers to the same 1 MB string. Normalising it whole for each cell took hours.
    const long = "Revenue grows   ".repeat(64 * 1024);
    const rows = Array.from({ length: 20_000 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}" t="s"><v>0</v></c></row>`).join("");
    const result = read(await parseOfficeFile("xlsx", xlsxFile({ sheetData: rows, sharedStrings: [long] })));

    const cut = `Row 1: ${"Revenue grows ".repeat(72).slice(0, WORKBOOK_LIMITS.charsPerCell)}…`;
    expect(result.blocks[1]?.text).toBe(cut);
    expect(result.blocks[0]?.text).toBe("Sheet Data: used range A1:A20000; rows list columns A to A.");
    expect(result.omitted).toEqual([expect.stringMatching(/^Rows \d+ to 20,000 of sheet Data, over the reader’s limit of 60,000 characters a sheet\.$/)]);
  });

  it("names columns as Excel does", () => {
    expect([1, 26, 27, 52, 53, 100, 101, 702, 703].map(columnName)).toEqual(["A", "Z", "AA", "AZ", "BA", "CV", "CW", "ZZ", "AAA"]);
  });
});
