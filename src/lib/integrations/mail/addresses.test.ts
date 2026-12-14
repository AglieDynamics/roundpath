import { describe, expect, it } from "vitest";
import { normalizeEmail, parseAddressList } from "./addresses";

describe("normalizeEmail", () => {
  it("trims and lower-cases an address", () => {
    expect(normalizeEmail("  Jane@NorthFund.VC ")).toBe("jane@northfund.vc");
  });

  it("refuses values that aren't a single address", () => {
    expect(normalizeEmail("")).toBeNull();
    expect(normalizeEmail(null)).toBeNull();
    expect(normalizeEmail("Jane Doe")).toBeNull();
    expect(normalizeEmail("jane@fund.vc, bob@fund.vc")).toBeNull();
    expect(normalizeEmail("<jane@fund.vc>")).toBeNull();
  });
});

describe("parseAddressList", () => {
  it("reads bare addresses and display names", () => {
    expect(parseAddressList("founder@acme.io")).toEqual(["founder@acme.io"]);
    expect(parseAddressList("Jane Partner <Jane@NorthFund.vc>")).toEqual(["jane@northfund.vc"]);
  });

  it("keeps commas inside quoted display names", () => {
    expect(parseAddressList('"Smith, Bob" <bob@fund.vc>, "Doe, Jane" <jane@fund.vc>')).toEqual(["bob@fund.vc", "jane@fund.vc"]);
  });

  it("ignores comments and escaped quotes", () => {
    expect(parseAddressList('bob@fund.vc (Bob, partner), "Jane \\"JD\\" Doe" <jane@fund.vc>')).toEqual(["bob@fund.vc", "jane@fund.vc"]);
  });

  it("flattens groups and drops empty ones", () => {
    expect(parseAddressList("Partners: a@fund.vc, b@fund.vc;, c@fund.vc")).toEqual(["a@fund.vc", "b@fund.vc", "c@fund.vc"]);
    expect(parseAddressList("undisclosed-recipients:;")).toEqual([]);
  });

  it("drops repeats and anything that isn't an address", () => {
    expect(parseAddressList("a@fund.vc, A@Fund.vc, not an address, <>, ")).toEqual(["a@fund.vc"]);
    expect(parseAddressList(null)).toEqual([]);
  });

  it("prefers the angle address over an address-like display name", () => {
    expect(parseAddressList('"old@fund.vc" <new@fund.vc>')).toEqual(["new@fund.vc"]);
  });
});
