import { describe, expect, it } from "vitest";
import { extractOfficeFile, notReadReason } from "./index";
import { ParseTimedOut, withinTimeLimit } from "./time-limit";

const OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

describe("Office file reading", () => {
  it("explains refused files in words the founder can act on", async () => {
    const encrypted = Buffer.concat([OLE, Buffer.alloc(504), Buffer.from("EncryptedPackage", "utf16le")]);
    expect(await extractOfficeFile("xlsx", encrypted)).toEqual({
      readable: false,
      reason: "The file is password-protected. Remove the password and upload it again.",
    });
    expect(await extractOfficeFile("docx", Buffer.concat([OLE, Buffer.alloc(504), Buffer.from("WordDocument", "utf16le")]))).toEqual({
      readable: false,
      reason: "The file is in the older Word format (.doc). Save it as .docx and upload it again.",
    });
    expect(notReadReason("xlsx", "too_large")).toBe(
      "The file unpacks to more than 50.0 MB, more than the reader opens. Remove sheets the review doesn’t need, or export the key sheets as CSV.",
    );
    expect(notReadReason("docx", "timed_out")).toBe("Reading the file took longer than 30 seconds. Remove large images, or export the document as PDF.");
    expect(notReadReason("xlsx", "damaged")).toBe("The file is damaged or isn’t an Excel workbook. Save it again from Excel and upload the new copy.");
  });

  it("time-boxes work that doesn't finish", async () => {
    await expect(withinTimeLimit(5, () => new Promise<never>(() => {}))).rejects.toBeInstanceOf(ParseTimedOut);
    await expect(withinTimeLimit(1000, async () => "read")).resolves.toBe("read");
    await expect(withinTimeLimit(1000, async () => Promise.reject(new Error("corrupt")))).rejects.toThrow("corrupt");
  });
});
