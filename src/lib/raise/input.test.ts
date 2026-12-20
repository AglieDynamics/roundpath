import { describe, expect, it } from "vitest";
import { escapeLikePattern, isCalendarDay, optionalAmount, optionalDay, optionalEmail, optionalText, optionalWebsite, requiredText } from "./input";

describe("isCalendarDay", () => {
  it("accepts real days only", () => {
    expect(isCalendarDay("2027-03-31")).toBe(true);
    expect(isCalendarDay("2028-02-29")).toBe(true);
    expect(isCalendarDay("2027-02-29")).toBe(false);
    expect(isCalendarDay("2027-13-01")).toBe(false);
    expect(isCalendarDay("31/03/2027")).toBe(false);
  });
});

describe("text fields", () => {
  it("trims and turns empty optional text into null", () => {
    expect(optionalText(10).parse("  hi  ")).toBe("hi");
    expect(optionalText(10).parse("   ")).toBeNull();
    expect(optionalText(3).safeParse("long").success).toBe(false);
  });

  it("requires text with a message", () => {
    const r = requiredText(10, "Add a title").safeParse("  ");
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toBe("Add a title");
  });
});

describe("optionalDay", () => {
  it("parses dates and empty input", () => {
    expect(optionalDay.parse("2027-01-15")).toBe("2027-01-15");
    expect(optionalDay.parse("")).toBeNull();
    expect(optionalDay.safeParse("tomorrow").success).toBe(false);
  });
});

describe("optionalAmount", () => {
  it("reads typed amounts", () => {
    expect(optionalAmount.parse("1,500,000")).toBe(1_500_000);
    expect(optionalAmount.parse("250k")).toBe(250_000);
    expect(optionalAmount.parse("")).toBeNull();
  });

  it("rejects text and negative amounts instead of dropping them", () => {
    expect(optionalAmount.safeParse("about a million").success).toBe(false);
    expect(optionalAmount.safeParse("-5").success).toBe(false);
  });
});

describe("contact fields", () => {
  it("normalises emails and rejects bad ones", () => {
    expect(optionalEmail.parse(" Ana@Fund.com ")).toBe("ana@fund.com");
    expect(optionalEmail.parse("")).toBeNull();
    expect(optionalEmail.safeParse("ana@").success).toBe(false);
  });

  it("adds https to bare websites", () => {
    expect(optionalWebsite.parse("fund.com")).toBe("https://fund.com");
    expect(optionalWebsite.parse("http://fund.com")).toBe("http://fund.com");
    expect(optionalWebsite.parse("")).toBeNull();
  });
});

describe("escapeLikePattern", () => {
  it("escapes LIKE wildcards and the escape character", () => {
    expect(escapeLikePattern("50%_fund\\")).toBe("50\\%\\_fund\\\\");
    expect(escapeLikePattern("Northfield")).toBe("Northfield");
  });
});
