import { describe, expect, it } from "vitest";
import { initials } from "./initials";

describe("initials", () => {
  it("takes the first letters of the first two words of a name", () => {
    expect(initials("Ana Pérez")).toBe("AP");
    expect(initials("Point Nine Capital")).toBe("PN");
  });

  it("doesn't split a name at punctuation inside a word", () => {
    expect(initials("qa-test Founder")).toBe("QF");
    expect(initials(".406 Ventures")).toBe("4V");
  });

  it("splits an email's local part at dots, dashes and underscores", () => {
    expect(initials("ana.perez@example.com")).toBe("AP");
    expect(initials("qa-test-investor@example.com")).toBe("QT");
  });

  it("falls back to a question mark", () => {
    expect(initials("!!!")).toBe("?");
    expect(initials("  ")).toBe("?");
  });
});
