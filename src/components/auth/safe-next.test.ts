import { describe, expect, it } from "vitest";
import { safeNext } from "./safe-next";

describe("safeNext", () => {
  it("keeps same-site paths", () => {
    expect(safeNext("/w/acme/raise?tab=1")).toBe("/w/acme/raise?tab=1");
  });
  it("blocks open redirects and falls back", () => {
    expect(safeNext("https://evil.example")).toBe("/app");
    expect(safeNext("//evil.example")).toBe("/app");
    expect(safeNext("/\\evil.example")).toBe("/app");
    expect(safeNext(null)).toBe("/app");
    expect(safeNext("", "/onboarding")).toBe("/onboarding");
  });
});
