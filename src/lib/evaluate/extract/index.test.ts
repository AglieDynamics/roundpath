import { Worker, type WorkerOptions } from "node:worker_threads";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { readInWorker } from "./index";
import { OFFICE_LIMITS } from "./limits";
import { notReadReason } from "./reasons";
import { docxFile } from "./test-zip";

const OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

/** worker.ts as extractOfficeFile starts it, compiled by tsx: Vitest's transform doesn't reach worker threads. */
const startThroughTsx = (options: WorkerOptions) => new Worker(new URL("./worker.ts", import.meta.url), { ...options, execArgv: ["--import", "tsx"] });

describe("Office file reading", () => {
  it("reads a workbook in the worker and posts the blocks back", async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet("P&L").addRow(["Revenue", 985]);
    const result = await readInWorker("xlsx", Buffer.from(await workbook.xlsx.writeBuffer()), startThroughTsx);
    expect(result).toMatchObject({
      readable: true,
      blocks: [
        { text: "Sheet P&L: used range A1:B1; rows list columns A to B.", anchor: { kind: "sheet", sheet: "P&L", row: null } },
        { text: "Row 1: Revenue | 985", anchor: { kind: "sheet", sheet: "P&L", row: 1 } },
      ],
    });
  }, 30_000);

  it("brings back the worker's reasons for files it refused", async () => {
    const encrypted = Buffer.concat([OLE, Buffer.alloc(504), Buffer.from("EncryptedPackage", "utf16le")]);
    expect(await readInWorker("xlsx", encrypted, startThroughTsx)).toEqual({ readable: false, reason: notReadReason("xlsx", "password_protected") });
    const dense = docxFile("<w:p/>".repeat(OFFICE_LIMITS.docx.markup));
    expect(await readInWorker("docx", dense, startThroughTsx)).toEqual({ readable: false, reason: notReadReason("docx", "too_complex") });
  }, 30_000);

  it("explains refused files in words the founder can act on", () => {
    expect(notReadReason("xlsx", "password_protected")).toBe("The file is password-protected. Remove the password and upload it again.");
    expect(notReadReason("docx", "legacy_format")).toBe("The file is in the older Word format (.doc). Save it as .docx and upload it again.");
    expect(notReadReason("xlsx", "too_large")).toBe(
      "The file unpacks to more than 50.0 MB, more than the reader opens. Remove sheets the review doesn’t need, or export the key sheets as CSV.",
    );
    expect(notReadReason("xlsx", "part_too_large")).toBe(
      "A sheet or another part of the workbook unpacks to more than 15.0 MB, more than the reader opens. Remove sheets the review doesn’t need, or export the key sheets as CSV.",
    );
    expect(notReadReason("docx", "too_complex")).toBe(
      "The file holds more text and formatting than the reader opens. Remove large images, or export the document as PDF.",
    );
    expect(notReadReason("docx", "timed_out")).toBe("Reading the file took longer than 30 seconds. Remove large images, or export the document as PDF.");
    expect(notReadReason("xlsx", "out_of_memory")).toBe(
      "Reading the file needed more memory than the reader has. Remove sheets the review doesn’t need, or export the key sheets as CSV.",
    );
    expect(notReadReason("docx", "crashed")).toBe("The reader stopped while opening the file. Save it again from Word and upload the new copy.");
    expect(notReadReason("xlsx", "damaged")).toBe("The file is damaged or isn’t an Excel workbook. Save it again from Excel and upload the new copy.");
  });
});
