import { describe, expect, it } from "vitest";
import { acceptFor, checkUpload, contentTypeOf, matchesSignature, SIGNATURE_BYTES, storedFileMatchesType, UploadRejected } from "./upload-rules";

const bytes = (s: string | number[]) => (typeof s === "string" ? new TextEncoder().encode(s) : Uint8Array.from(s));

describe("checkUpload", () => {
  it("accepts a PDF deck under 50 MB", () => {
    expect(() => checkUpload("deck", "application/pdf", 12 * 1024 ** 2)).not.toThrow();
  });
  it("rejects the wrong type, empty files and oversize files", () => {
    expect(() => checkUpload("deck", "image/png", 1000)).toThrow(UploadRejected);
    expect(() => checkUpload("deck", "application/pdf", 0)).toThrow(UploadRejected);
    expect(() => checkUpload("deck", "application/pdf", 51 * 1024 ** 2)).toThrow(/too large/);
  });
  it("takes PNG, JPEG and WebP logos up to 1 MB, never SVG", () => {
    expect(() => checkUpload("logo", "image/png", 1024 ** 2)).not.toThrow();
    expect(() => checkUpload("logo", "image/jpeg", 40_000)).not.toThrow();
    expect(() => checkUpload("logo", "image/webp", 40_000)).not.toThrow();
    expect(() => checkUpload("logo", "image/png", 1024 ** 2 + 1)).toThrow(/too large/);
    expect(() => checkUpload("logo", "image/svg+xml", 2_000)).toThrow(/isn’t accepted/);
    expect(() => checkUpload("logo", "image/gif", 2_000)).toThrow(UploadRejected);
  });
  it("allows spreadsheets in evaluation orders up to 200 MB", () => {
    const xlsx = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    expect(() => checkUpload("order_input", xlsx, 150 * 1024 ** 2)).not.toThrow();
  });
});

describe("matchesSignature", () => {
  it("recognises PDF, Office (ZIP), PNG and JPEG headers", () => {
    expect(matchesSignature("application/pdf", bytes("%PDF-1.7"))).toBe(true);
    expect(matchesSignature("application/pdf", bytes("<html>  "))).toBe(false);
    expect(
      matchesSignature("application/vnd.openxmlformats-officedocument.wordprocessingml.document", bytes([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0])),
    ).toBe(true);
    expect(matchesSignature("image/png", bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
    expect(matchesSignature("image/jpeg", bytes([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
  });
  it("recognises WebP by its RIFF container and WEBP form type", () => {
    const webp = bytes([...new TextEncoder().encode("RIFF"), 0x24, 0, 0, 0, ...new TextEncoder().encode("WEBP")]);
    expect(webp.length).toBe(SIGNATURE_BYTES);
    expect(matchesSignature("image/webp", webp)).toBe(true);
    expect(matchesSignature("image/webp", bytes([...new TextEncoder().encode("RIFF"), 0x24, 0, 0, 0, ...new TextEncoder().encode("WAVE")]))).toBe(false);
    expect(matchesSignature("image/webp", webp.subarray(0, 8))).toBe(false);
    expect(matchesSignature("image/png", bytes("<svg xmlns"))).toBe(false);
  });
  it("lets types without a known signature through", () => {
    expect(matchesSignature("text/csv", bytes("a,b,c\n"))).toBe(true);
  });
});

describe("storedFileMatchesType", () => {
  // A complete 1×1 lossless WebP image. Its form type sits at bytes 8 to 11, past the first 8.
  const webp = Uint8Array.from(Buffer.from("UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==", "base64"));
  /** Storage's ranged read of an uploaded file: up to the bytes asked for. */
  const stored = (file: Uint8Array) => async (count: number) => file.subarray(0, count);

  it("reads enough of an uploaded WebP logo to recognise it", async () => {
    await expect(storedFileMatchesType("image/webp", stored(webp))).resolves.toBe(true);
  });

  it("rejects an upload whose contents don't match its declared type", async () => {
    await expect(storedFileMatchesType("image/png", stored(webp))).resolves.toBe(false);
    await expect(storedFileMatchesType("image/webp", stored(bytes("<svg xmlns=\"http://www.w3.org/2000/svg\">")))).resolves.toBe(false);
  });
});

describe("contentTypeOf and acceptFor", () => {
  it("uses the browser's type, else the file extension", () => {
    expect(contentTypeOf({ name: "model.xlsx", type: "" })).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    expect(contentTypeOf({ name: "deck.PDF", type: "" })).toBe("application/pdf");
    expect(contentTypeOf({ name: "notes.txt", type: "text/plain" })).toBe("text/plain");
    expect(contentTypeOf({ name: "archive.zip", type: "" })).toBe("application/octet-stream");
  });
  it("lists types and extensions for a file input", () => {
    const accept = acceptFor("deal_document").split(",");
    expect(accept).toContain("application/pdf");
    expect(accept).toContain(".pptx");
    expect(acceptFor("deck").split(",")).toEqual(["application/pdf", ".pdf"]);
    expect(acceptFor("logo").split(",")).toEqual(["image/png", "image/jpeg", "image/webp", ".png", ".jpg", ".jpeg", ".webp"]);
  });
});
