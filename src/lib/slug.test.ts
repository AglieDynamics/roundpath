import { describe, expect, it } from "vitest";
import { slugify } from "./slug";

describe("slugify", () => {
  it("lowercases and hyphenates names", () => {
    expect(slugify("Acme Robotics")).toBe("acme-robotics");
    expect(slugify("  Northfield   Capital, LP ")).toBe("northfield-capital-lp");
  });
  it("strips accents and symbols", () => {
    expect(slugify("Café Ventures & Co.")).toBe("cafe-ventures-co");
    expect(slugify("Mandić Fund")).toBe("mandic-fund");
  });
  it("caps the length and never returns an empty slug", () => {
    expect(slugify("a".repeat(80))).toHaveLength(40);
    expect(slugify("!!!")).toBe("workspace");
  });
});
