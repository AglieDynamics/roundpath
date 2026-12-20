import { describe, expect, it } from "vitest";
import { DOCX, MAX_OFFICE_UNPACKED_BYTES, readability, XLSX } from "./material";

describe("material readability", () => {
  const ready = (contentType: string, sizeBytes = 1000) => ({ contentType, sizeBytes, status: "ready" });

  it("reads Excel and Word files up to the unpacked limit", () => {
    expect(readability(ready(XLSX))).toEqual({ readable: true, kind: "xlsx" });
    expect(readability(ready(XLSX, MAX_OFFICE_UNPACKED_BYTES.xlsx))).toEqual({ readable: true, kind: "xlsx" });
    expect(readability(ready(DOCX, MAX_OFFICE_UNPACKED_BYTES.docx))).toEqual({ readable: true, kind: "docx" });
  });

  it("refuses larger ones before downloading them, saying what to do", () => {
    expect(readability(ready(XLSX, MAX_OFFICE_UNPACKED_BYTES.xlsx + 1))).toEqual({
      readable: false,
      reason: "Excel files over 50.0 MB can’t be read. Remove sheets the review doesn’t need, or export the key sheets as CSV.",
    });
    expect(readability(ready(DOCX, MAX_OFFICE_UNPACKED_BYTES.docx + 1))).toEqual({
      readable: false,
      reason: "Word files over 100.0 MB can’t be read. Remove large images, or export the document as PDF.",
    });
  });
});
