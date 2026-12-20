import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "./csv";

describe("csvCell", () => {
  it("leaves plain text alone", () => {
    expect(csvCell("Northfield Capital")).toBe("Northfield Capital");
  });

  it("quotes commas, quotes and line breaks", () => {
    expect(csvCell("Berlin, Germany")).toBe('"Berlin, Germany"');
    expect(csvCell('Said "maybe"')).toBe('"Said ""maybe"""');
    expect(csvCell("line one\nline two")).toBe('"line one\nline two"');
    expect(csvCell("a\r\nb")).toBe('"a\r\nb"');
  });

  it("neutralises cells a spreadsheet would run as a formula", () => {
    expect(csvCell("=HYPERLINK(\"http://x\")")).toBe('"\'=HYPERLINK(""http://x"")"');
    expect(csvCell("+1 call")).toBe("'+1 call");
    expect(csvCell("-2")).toBe("'-2");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("\tcmd")).toBe("'\tcmd");
  });

  it("writes numbers as numbers, including negatives", () => {
    expect(csvCell(-250000)).toBe("-250000");
    expect(csvCell(1.5)).toBe("1.5");
    expect(csvCell(Number.NaN)).toBe("");
  });

  it("writes empty values as empty cells", () => {
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell("")).toBe("");
  });

  it("writes booleans as words", () => {
    expect(csvCell(true)).toBe("true");
    expect(csvCell(false)).toBe("false");
  });
});

describe("toCsv", () => {
  it("joins a header and rows with CRLF and ends with a newline", () => {
    expect(
      toCsv(
        ["Investor", "Stage", "Amount"],
        [
          ["Acme, Ventures", "Meeting", 250000],
          ["Solo", null, null],
        ],
      ),
    ).toBe('Investor,Stage,Amount\r\n"Acme, Ventures",Meeting,250000\r\nSolo,,\r\n');
  });

  it("writes just the header when there are no rows", () => {
    expect(toCsv(["Title"], [])).toBe("Title\r\n");
  });
});
