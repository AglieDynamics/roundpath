/**
 * Excel workbooks as text the reader can cite row by row. Each sheet with values becomes a
 * heading block (its name and used range) and one block per row with values, such as
 * "Row 14: Revenue | 985 | 1840": the cells of the sheet's used columns in order, empty ones
 * left blank. Formulas show the result Excel saved with the file, numbers are written plainly
 * (cells formatted as percentages as percentages), dates as YYYY-MM-DD. Rows, columns and
 * characters are capped per sheet and per workbook, and what the caps leave out is listed.
 * Run only after checkContainer has passed the file. Pure: safe for tests.
 */
import ExcelJS from "exceljs";
import type { Cell, CellFormulaValue, CellSharedFormulaValue, CellValue, Worksheet } from "exceljs";
import { numbered, omittedContext, overLimit } from "./omitted";
import type { ExtractedText, TextBlock } from "./types";

export const WORKBOOK_LIMITS = {
  /** Rows with values read per sheet: room for a P&L, a cash flow or a cap table, not a data dump. */
  rowsPerSheet: 500,
  /** Columns read per sheet from the first used one: five years by month, with labels, fit. */
  columnsPerSheet: 100,
  charsPerSheet: 60_000,
  /** Keeps one workbook from crowding the deck out of the reader's context. */
  charsPerWorkbook: 250_000,
  /** Longer cells are cut, marked with an ellipsis. */
  charsPerCell: 1_000,
} as const;

const CONTEXT =
  "An Excel workbook, sheet by sheet. Each sheet starts with a line naming it and its used range; each line after that is one row (“Row 14: …”) with the row's cells in column order, separated by “|”, empty cells left blank. Formula cells show the result saved in the file. Numbers are unformatted except percentages; dates are YYYY-MM-DD.";

type SheetRow = { number: number; cells: Map<number, string> };
type SheetRead = {
  blocks: TextBlock[];
  omitted: string[];
  chars: number;
  rowsRead: number;
  /** The workbook's character budget ran out in this sheet, so no later sheet is read. */
  workbookFull: boolean;
};

export async function readWorkbook(bytes: Buffer): Promise<ExtractedText> {
  const workbook = new ExcelJS.Workbook();
  // ExcelJS types `load` as taking an ArrayBuffer; a copy gives it one that holds only this file.
  await workbook.xlsx.load(new Uint8Array(bytes).buffer);

  const blocks: TextBlock[] = [];
  const omitted: string[] = [];
  const unreadSheets: string[] = [];
  let budget: number = WORKBOOK_LIMITS.charsPerWorkbook;
  let workbookFull = false;
  for (const sheet of workbook.worksheets) {
    const rows = sheetRows(sheet);
    if (rows.length === 0) continue;
    const read: SheetRead | null = workbookFull ? null : readSheet(sheet, rows, budget);
    // A sheet the budget ran out on before its first row is listed with the sheets not read at all.
    if (read === null || (read.workbookFull && read.rowsRead === 0)) {
      unreadSheets.push(sheet.name);
      workbookFull = true;
      continue;
    }
    blocks.push(...read.blocks);
    omitted.push(...read.omitted);
    budget -= read.chars;
    workbookFull = read.workbookFull;
  }
  if (unreadSheets.length > 0) {
    const part = unreadSheets.length === 1 ? `sheet ${unreadSheets[0]}` : `sheets ${unreadSheets.join(", ")}`;
    omitted.push(overLimit(part, WORKBOOK_LIMITS.charsPerWorkbook, "characters", "workbook"));
  }
  return { blocks, omitted, context: CONTEXT + omittedContext(omitted) };
}

/** The rows that have at least one value, each with its non-empty cells by column number. */
function sheetRows(sheet: Worksheet): SheetRow[] {
  const rows: SheetRow[] = [];
  sheet.eachRow((row, number) => {
    const cells = new Map<number, string>();
    row.eachCell((cell, column) => {
      const text = cellText(cell);
      if (text !== "") cells.set(column, text);
    });
    if (cells.size > 0) rows.push({ number, cells });
  });
  return rows;
}

function readSheet(sheet: Worksheet, rows: readonly SheetRow[], workbookBudget: number): SheetRead {
  const name = sheet.name;
  let firstColumn = Number.POSITIVE_INFINITY;
  let lastColumn = 0;
  for (const row of rows) {
    for (const column of row.cells.keys()) {
      firstColumn = Math.min(firstColumn, column);
      lastColumn = Math.max(lastColumn, column);
    }
  }
  const lastReadColumn = Math.min(lastColumn, firstColumn + WORKBOOK_LIMITS.columnsPerSheet - 1);
  const firstRow = rows[0]!.number;
  const lastRow = rows[rows.length - 1]!.number;

  const hidden = sheet.state === "visible" ? "" : " (hidden)";
  const heading = `Sheet ${name}${hidden}: used range ${columnName(firstColumn)}${firstRow}:${columnName(lastColumn)}${lastRow}; rows list columns ${columnName(firstColumn)} to ${columnName(lastReadColumn)}.`;
  const blocks: TextBlock[] = [{ text: heading, anchor: { kind: "sheet", sheet: name, row: null } }];
  const omitted: string[] = [];
  if (lastColumn > lastReadColumn) {
    const part = `${numbered("column", lastReadColumn + 1, lastColumn, columnName)} of sheet ${name}`;
    omitted.push(overLimit(part, WORKBOOK_LIMITS.columnsPerSheet, "columns", "sheet"));
  }

  const workbookBound = workbookBudget < WORKBOOK_LIMITS.charsPerSheet;
  const budget = Math.min(WORKBOOK_LIMITS.charsPerSheet, workbookBudget);
  let chars = heading.length;
  for (const [index, row] of rows.entries()) {
    const rest = `${numbered("row", row.number, lastRow)} of sheet ${name}`;
    if (index === WORKBOOK_LIMITS.rowsPerSheet) {
      omitted.push(overLimit(rest, WORKBOOK_LIMITS.rowsPerSheet, "rows", "sheet"));
      break;
    }
    const text = rowText(row, firstColumn, lastReadColumn);
    // A row whose values all sit past the column limit is covered by the columns note.
    if (text === null) continue;
    if (chars + text.length > budget) {
      if (workbookBound) {
        omitted.push(overLimit(rest, WORKBOOK_LIMITS.charsPerWorkbook, "characters", "workbook"));
        return { blocks, omitted, chars, rowsRead: blocks.length - 1, workbookFull: true };
      }
      omitted.push(overLimit(rest, WORKBOOK_LIMITS.charsPerSheet, "characters", "sheet"));
      break;
    }
    blocks.push({ text, anchor: { kind: "sheet", sheet: name, row: row.number } });
    chars += text.length;
  }
  return { blocks, omitted, chars, rowsRead: blocks.length - 1, workbookFull: false };
}

/** "Row 14: Revenue | 985 | 1840", with blanks for empty cells and no trailing blanks. */
function rowText(row: SheetRow, firstColumn: number, lastColumn: number): string | null {
  const slots: string[] = [];
  for (let column = firstColumn; column <= lastColumn; column++) slots.push(row.cells.get(column) ?? "");
  while (slots.length > 0 && slots[slots.length - 1] === "") slots.pop();
  return slots.length === 0 ? null : `Row ${row.number}: ${slots.join(" | ")}`;
}

/** 1 is A, 26 is Z, 27 is AA. */
export function columnName(column: number): string {
  let name = "";
  for (let n = column; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

function cellText(cell: Cell): string {
  // A merged range keeps its value in its first cell; the others repeat it and are skipped.
  if (cell.type === ExcelJS.ValueType.Merge) return "";
  const value = cell.value;
  if (isFormula(value)) {
    return value.result === undefined ? `=${cell.formula} (not calculated)` : valueText(value.result, cell.numFmt);
  }
  return valueText(value, cell.numFmt);
}

function isFormula(value: CellValue): value is CellFormulaValue | CellSharedFormulaValue {
  return typeof value === "object" && value !== null && !(value instanceof Date) && ("formula" in value || "sharedFormula" in value);
}

/** `numFmt` is typed as a string but is undefined on cells without a number format. */
function valueText(value: CellValue, numFmt: string | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return numberText(value, isPercentFormat(numFmt));
  if (typeof value === "string") return tidy(value);
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (value instanceof Date) return dateText(value);
  if ("error" in value) return value.error;
  if ("richText" in value) return tidy(value.richText.map((r) => r.text).join(""));
  if ("hyperlink" in value) return valueText(value.text, numFmt);
  return "";
}

/** 15 significant digits drop binary noise (0.1 + 0.2 is 0.3) and keep every real digit. */
function numberText(value: number, percentage: boolean): string {
  if (!Number.isFinite(value)) return "";
  const scaled = percentage ? value * 100 : value;
  const text = String(Number(scaled.toPrecision(15)));
  return percentage ? `${text}%` : text;
}

/** A number format shows a percentage when it has a % outside quoted text, escapes and [sections]. */
function isPercentFormat(numFmt: string | undefined): boolean {
  return numFmt !== undefined && numFmt.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, "").includes("%");
}

/** Excel dates carry no zone, and the parser reads them as UTC. Times of day sit on Excel's day zero. */
function dateText(value: Date): string {
  if (Number.isNaN(value.getTime())) return "";
  const iso = value.toISOString();
  const day = iso.slice(0, 10);
  const time = iso.slice(11, 16);
  if (value.getUTCFullYear() < 1900) return time;
  return time === "00:00" ? day : `${day} ${time}`;
}

function tidy(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim().replace(/\|/g, "\\|");
  return flat.length > WORKBOOK_LIMITS.charsPerCell ? `${flat.slice(0, WORKBOOK_LIMITS.charsPerCell)}…` : flat;
}
