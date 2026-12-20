import { describe, expect, it } from "vitest";
import { exportFilename, isExportDataset } from "./export-datasets";

describe("export datasets", () => {
  it("accepts only the published datasets", () => {
    expect(isExportDataset("pipeline.csv")).toBe(true);
    expect(isExportDataset("round-report.pdf")).toBe(true);
    expect(isExportDataset("pipeline.xlsx")).toBe(false);
    expect(isExportDataset("../secrets")).toBe(false);
  });

  it("names downloads after the workspace, dataset and day", () => {
    expect(exportFilename("acme", "deck-views.csv", "2026-12-11")).toBe("acme-deck-views-2026-12-11.csv");
    expect(exportFilename("acme", "round-report.pdf", "2026-12-11")).toBe("acme-round-report-2026-12-11.pdf");
  });
});
