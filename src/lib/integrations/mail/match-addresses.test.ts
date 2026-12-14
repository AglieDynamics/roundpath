import { describe, expect, it } from "vitest";
import { boardAddresses, matchAddressChange } from "./match-addresses";

describe("boardAddresses", () => {
  const rows = [
    { name: "North Fund", contactEmail: "Jane@NorthFund.vc" },
    { name: "South Capital", contactEmail: "bob@southcap.com" },
    { name: "North Fund (seed)", contactEmail: "jane@northfund.vc" },
    { name: "No email", contactEmail: null },
    { name: "Typo", contactEmail: "not an email" },
  ];

  it("groups investors by normalized address and marks the confirmed ones", () => {
    expect(boardAddresses(rows, ["jane@northfund.vc"])).toEqual([
      { address: "bob@southcap.com", investors: ["South Capital"], confirmed: false },
      { address: "jane@northfund.vc", investors: ["North Fund", "North Fund (seed)"], confirmed: true },
    ]);
  });

  it("lists everything as waiting before the owner confirms anything", () => {
    expect(boardAddresses(rows, []).every((a) => !a.confirmed)).toBe(true);
  });

  it("ignores confirmed addresses that are no longer on the board", () => {
    expect(boardAddresses([{ name: "A", contactEmail: "a@fund.com" }], ["gone@fund.com"])).toEqual([
      { address: "a@fund.com", investors: ["A"], confirmed: false },
    ]);
  });
});

describe("matchAddressChange", () => {
  const board = ["jane@northfund.vc", "bob@southcap.com", "ann@east.vc"];

  it("stores the chosen board addresses, normalized and sorted, and reports what changed", () => {
    expect(matchAddressChange({ current: ["bob@southcap.com"], chosen: [" Jane@NorthFund.vc", "jane@northfund.vc", "ann@east.vc"], board })).toEqual({
      next: ["ann@east.vc", "jane@northfund.vc"],
      added: ["ann@east.vc", "jane@northfund.vc"],
      removed: ["bob@southcap.com"],
    });
  });

  it("refuses addresses that aren’t on the board", () => {
    expect(matchAddressChange({ current: [], chosen: ["stranger@else.com", "not an email"], board }).next).toEqual([]);
  });

  it("drops confirmed addresses that have left the board", () => {
    expect(matchAddressChange({ current: ["old@northfund.vc", "bob@southcap.com"], chosen: ["bob@southcap.com"], board })).toEqual({
      next: ["bob@southcap.com"],
      added: [],
      removed: ["old@northfund.vc"],
    });
  });

  it("reports no change when the choice is what is stored", () => {
    expect(matchAddressChange({ current: ["bob@southcap.com"], chosen: ["bob@southcap.com"], board })).toEqual({
      next: ["bob@southcap.com"],
      added: [],
      removed: [],
    });
  });
});
