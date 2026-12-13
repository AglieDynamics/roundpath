import { describe, expect, it } from "vitest";
import {
  DEFAULT_FOLDERS,
  FILE_LABEL_MAX,
  canDeleteFolder,
  dataRoomContentType,
  downloadFilename,
  fileKind,
  fitsQuota,
  grantRecipientLabel,
  grantState,
  isAccessAction,
  isPermutation,
  labelFromFilename,
  maskEmail,
  moveId,
  normalizeEmail,
  opensInViewer,
  quotaUsage,
  roomState,
} from "./data-room-rules";

const GB = 1024 ** 3;
const now = new Date("2026-12-12T12:00:00Z");
const past = new Date("2026-12-01T00:00:00Z");
const future = new Date("2027-01-01T00:00:00Z");

describe("folders", () => {
  it("starts every room with the four spec folders", () => {
    expect(DEFAULT_FOLDERS.map((f) => f.name)).toEqual(["Financials", "Legal", "Cap table", "Product"]);
  });
  it("deletes only empty custom folders", () => {
    expect(canDeleteFolder({ kind: "other", fileCount: 0 })).toBe(true);
    expect(canDeleteFolder({ kind: "other", fileCount: 2 })).toBe(false);
    expect(canDeleteFolder({ kind: "legal", fileCount: 0 })).toBe(false);
  });
  it("moves an id one place and stops at the ends", () => {
    expect(moveId(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
    expect(moveId(["a", "b", "c"], "b", 1)).toEqual(["a", "c", "b"]);
    expect(moveId(["a", "b", "c"], "a", -1)).toEqual(["a", "b", "c"]);
    expect(moveId(["a", "b", "c"], "c", 1)).toEqual(["a", "b", "c"]);
    expect(moveId(["a", "b"], "x", 1)).toEqual(["a", "b"]);
  });
  it("accepts only true reorderings", () => {
    expect(isPermutation(["a", "b", "c"], ["c", "a", "b"])).toBe(true);
    expect(isPermutation(["a", "b", "c"], ["a", "b"])).toBe(false);
    expect(isPermutation(["a", "b", "c"], ["a", "a", "b"])).toBe(false);
    expect(isPermutation(["a", "b"], ["a", "x"])).toBe(false);
  });
});

describe("files", () => {
  it("classifies accepted types", () => {
    expect(fileKind("application/pdf")).toBe("pdf");
    expect(fileKind("image/jpeg")).toBe("image");
    expect(fileKind("text/csv")).toBe("csv");
    expect(fileKind("application/zip")).toBeNull();
  });
  it("opens only PDFs and images in the viewer", () => {
    expect(opensInViewer("application/pdf")).toBe(true);
    expect(opensInViewer("image/png")).toBe(true);
    expect(opensInViewer("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).toBe(false);
    expect(opensInViewer("text/csv")).toBe(false);
  });
  it("keeps an accepted browser type and falls back to the extension", () => {
    expect(dataRoomContentType({ name: "deck.pdf", type: "application/pdf" })).toBe("application/pdf");
    expect(dataRoomContentType({ name: "metrics.csv", type: "application/vnd.ms-excel" })).toBe("text/csv");
    expect(dataRoomContentType({ name: "Model.XLSX", type: "" })).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    expect(dataRoomContentType({ name: "photo.JPG", type: "" })).toBe("image/jpeg");
  });
  it("rejects types the data room doesn't accept", () => {
    expect(dataRoomContentType({ name: "old.xls", type: "application/vnd.ms-excel" })).toBeNull();
    expect(dataRoomContentType({ name: "archive.zip", type: "application/zip" })).toBeNull();
    expect(dataRoomContentType({ name: "no-extension", type: "" })).toBeNull();
  });
  it("downloads under the label with the original extension", () => {
    expect(downloadFilename("Cap table Q3", "cap_table_v7.XLSX")).toBe("Cap table Q3.xlsx");
    expect(downloadFilename("Notes", "notes")).toBe("Notes");
  });
  it("builds labels from file names", () => {
    expect(labelFromFilename("Cap_table_2026-Q3.xlsx")).toBe("Cap table 2026-Q3");
    expect(labelFromFilename("  Board   minutes.pdf")).toBe("Board minutes");
    expect(labelFromFilename(".pdf")).toBe("Untitled file");
    expect(labelFromFilename(`${"x".repeat(300)}.pdf`)).toHaveLength(FILE_LABEL_MAX);
  });
});

describe("quota", () => {
  it("reports usage against the allowance", () => {
    expect(quotaUsage(GB / 2, 2 * GB)).toEqual({
      usedBytes: GB / 2,
      limitBytes: 2 * GB,
      remainingBytes: 1.5 * GB,
      ratio: 0.25,
      nearlyFull: false,
    });
  });
  it("warns when nearly full and caps the ratio", () => {
    expect(quotaUsage(1.9 * GB, 2 * GB).nearlyFull).toBe(true);
    expect(quotaUsage(3 * GB, 2 * GB)).toMatchObject({ ratio: 1, remainingBytes: 0 });
  });
  it("treats a zero allowance as full", () => {
    expect(quotaUsage(0, 0)).toMatchObject({ ratio: 1, remainingBytes: 0, nearlyFull: true });
  });
  it("fits uploads up to the limit exactly", () => {
    expect(fitsQuota(GB, GB, 2 * GB)).toBe(true);
    expect(fitsQuota(GB, GB + 1, 2 * GB)).toBe(false);
    expect(fitsQuota(0, 1, 0)).toBe(false);
  });
});

describe("grant state", () => {
  it("is active until it expires", () => {
    expect(grantState({ revokedAt: null, expiresAt: null }, now)).toBe("active");
    expect(grantState({ revokedAt: null, expiresAt: future }, now)).toBe("active");
    expect(grantState({ revokedAt: null, expiresAt: past }, now)).toBe("expired");
    expect(grantState({ revokedAt: null, expiresAt: now }, now)).toBe("expired");
  });
  it("reports revoked over expired", () => {
    expect(grantState({ revokedAt: past, expiresAt: past }, now)).toBe("revoked");
  });
  it("closes active grants when the workspace has no data room", () => {
    expect(roomState({ revokedAt: null, expiresAt: null }, true, now)).toBe("active");
    expect(roomState({ revokedAt: null, expiresAt: null }, false, now)).toBe("closed");
    expect(roomState({ revokedAt: past, expiresAt: null }, false, now)).toBe("revoked");
  });
});

describe("recipients", () => {
  it("normalizes emails", () => {
    expect(normalizeEmail("  Jane.Doe@Fund.VC ")).toBe("jane.doe@fund.vc");
  });
  it("labels a grant by investor, else email", () => {
    expect(grantRecipientLabel({ investorName: "Northfield", recipientEmail: "a@b.co" })).toBe("Northfield");
    expect(grantRecipientLabel({ investorName: null, recipientEmail: "a@b.co" })).toBe("a@b.co");
  });
  it("masks all but the first character of the local part", () => {
    expect(maskEmail("jane.doe@northfield.vc")).toBe("j•••@northfield.vc");
    expect(maskEmail("j@x.io")).toBe("j•••@x.io");
    expect(maskEmail("not-an-email")).toBe("•••");
  });
  it("recognises access actions", () => {
    expect(isAccessAction("view")).toBe(true);
    expect(isAccessAction("download")).toBe(true);
    expect(isAccessAction("print")).toBe(false);
  });
});
