import { describe, expect, it } from "vitest";
import {
  allocateNav,
  allocateProRata,
  callableAmount,
  calledOn,
  capitalAccount,
  committedBy,
  lpMultiples,
  periodActivity,
  totalAccounts,
  totalCents,
  type LpFlow,
} from "./capital-account";

/** A call as recorded: its call date is the date it was made, unless the test says otherwise. */
function call(amount: number, flowDate: string, partial: Partial<LpFlow> = {}): LpFlow {
  return { kind: "capital_call", status: "called", amount, flowDate, calledOn: flowDate, dueDate: null, ...partial };
}

function distribution(amount: number, flowDate: string, partial: Partial<LpFlow> = {}): LpFlow {
  return { kind: "distribution", status: "settled", amount, flowDate, calledOn: null, dueDate: null, ...partial };
}

describe("capitalAccount", () => {
  it("separates called, paid in, outstanding, unfunded and distributed", () => {
    const flows = [
      call(100_000, "2026-02-01", { status: "settled" }),
      call(50_000, "2026-11-20", { dueDate: "2026-12-05" }),
      distribution(20_000, "2026-06-30"),
      distribution(5_000, "2026-12-01", { status: "scheduled", dueDate: "2027-01-15" }),
    ];
    expect(capitalAccount(1_000_000, flows, "2026-12-31")).toEqual({
      commitment: 1_000_000,
      called: 150_000,
      paidIn: 100_000,
      outstanding: 50_000,
      unfunded: 850_000,
      distributed: 20_000,
      declared: 5_000,
    });
  });

  it("ignores flows after the as-of date", () => {
    const flows = [call(100_000, "2026-02-01", { status: "settled" }), call(40_000, "2027-01-10"), distribution(10_000, "2027-02-01")];
    const account = capitalAccount(500_000, flows, "2026-12-31");
    expect(account.called).toBe(100_000);
    expect(account.distributed).toBe(0);
  });

  it("keeps a received call's call date: called from the notice, paid in from the day received", () => {
    // Noticed 2026-12-15, due 2027-01-15, received late on 2027-01-20.
    const received = call(100_000, "2027-01-20", { status: "settled", calledOn: "2026-12-15", dueDate: "2027-01-15" });
    expect(calledOn(received)).toBe("2026-12-15");
    expect(capitalAccount(1_000_000, [received], "2026-12-31")).toMatchObject({ called: 100_000, paidIn: 0, outstanding: 100_000 });
    expect(capitalAccount(1_000_000, [received], "2027-01-31")).toMatchObject({ called: 100_000, paidIn: 100_000, outstanding: 0 });
  });

  it("counts a call received before its due date as called from its notice", () => {
    const early = call(10, "2026-12-10", { status: "settled", calledOn: "2026-12-01", dueDate: "2026-12-20" });
    expect(calledOn(early)).toBe("2026-12-01");
  });

  it("falls back to the ledger date for a call recorded without a call date", () => {
    expect(calledOn(call(10, "2026-12-10", { status: "settled", calledOn: null }))).toBe("2026-12-10");
  });

  it("reports activity inside a period only", () => {
    const flows = [
      call(10_000, "2026-09-30", { status: "settled" }),
      call(20_000, "2026-10-01", { status: "settled" }),
      call(5_000, "2026-12-31"),
      distribution(7_000, "2026-11-15"),
      distribution(3_000, "2026-11-20", { status: "scheduled" }),
    ];
    expect(periodActivity(flows, "2026-10-01", "2026-12-31")).toEqual({ called: 25_000, distributed: 7_000 });
  });

  it("puts a call in the quarter it was made, not the quarter it was received", () => {
    const flows = [call(40_000, "2027-01-05", { status: "settled", calledOn: "2026-12-20" })];
    expect(periodActivity(flows, "2026-10-01", "2026-12-31").called).toBe(40_000);
    expect(periodActivity(flows, "2027-01-01", "2027-03-31").called).toBe(0);
  });

  it("adds accounts together without float drift", () => {
    const a = capitalAccount(0.1, [call(0.1, "2026-01-01", { status: "settled" })], "2026-12-31");
    const b = capitalAccount(0.2, [call(0.2, "2026-01-01", { status: "settled" })], "2026-12-31");
    expect(totalAccounts([a, b]).paidIn).toBe(0.3);
  });
});

describe("committedBy", () => {
  it("keeps only LPs committed on or before the as-of date", () => {
    const commitments = [
      { lpId: "early", committedOn: "2026-03-01" },
      { lpId: "on-the-day", committedOn: "2026-09-30" },
      { lpId: "later", committedOn: "2026-10-02" },
    ];
    expect(committedBy(commitments, "2026-09-30").map((c) => c.lpId)).toEqual(["early", "on-the-day"]);
    expect(committedBy(commitments, "2026-12-31")).toHaveLength(3);
  });
});

describe("allocateProRata", () => {
  it("splits pro rata and always adds up to the total in cents", () => {
    const parts = allocateProRata(100, [
      { id: "a", weight: 1 },
      { id: "b", weight: 1 },
      { id: "c", weight: 1 },
    ])!;
    expect(parts.map((p) => p.amount)).toEqual([33.34, 33.33, 33.33]);
    expect(totalCents(parts.map((p) => p.amount))).toBe(100);
  });

  it("gives leftover cents to the largest remainders", () => {
    const parts = allocateProRata(1, [
      { id: "a", weight: 1 },
      { id: "b", weight: 2 },
    ])!;
    expect(parts).toEqual([
      { id: "a", amount: 0.33 },
      { id: "b", amount: 0.67 },
    ]);
  });

  it("is exact for large commitments and awkward totals", () => {
    const weights = [
      { id: "a", weight: 12_345_678.9 },
      { id: "b", weight: 98_765_432.1 },
      { id: "c", weight: 7.7777 },
    ];
    const parts = allocateProRata(1_000_000.01, weights)!;
    expect(totalCents(parts.map((p) => p.amount))).toBe(1_000_000.01);
    expect(parts[2]!.amount).toBe(0.07);
  });

  it("gives nothing to zero weights and null when every weight is zero", () => {
    expect(allocateProRata(50, [{ id: "a", weight: 0 }, { id: "b", weight: 5 }])).toEqual([
      { id: "a", amount: 0 },
      { id: "b", amount: 50 },
    ]);
    expect(allocateProRata(50, [{ id: "a", weight: 0 }])).toBeNull();
  });

  it("rejects negative amounts", () => {
    expect(() => allocateProRata(-1, [{ id: "a", weight: 1 }])).toThrow(RangeError);
  });
});

describe("allocateNav", () => {
  it("allocates NAV pro rata to paid-in capital, summing exactly to NAV", () => {
    const shares = allocateNav(1_000_000, [
      { id: "a", paidIn: 300_000 },
      { id: "b", paidIn: 600_000 },
      { id: "c", paidIn: 0 },
    ])!;
    expect(shares.get("a")).toEqual({ navShare: 333_333.33, ratio: 1 / 3 });
    expect(shares.get("b")).toEqual({ navShare: 666_666.67, ratio: 2 / 3 });
    expect(shares.get("c")).toEqual({ navShare: 0, ratio: 0 });
  });

  it("allocates nothing before anyone has paid in", () => {
    expect(allocateNav(500, [{ id: "a", paidIn: 0 }])).toBeNull();
  });
});

describe("lpMultiples and callableAmount", () => {
  it("computes the LP's DPI and TVPI from their own account", () => {
    expect(lpMultiples({ paidIn: 100, distributed: 50 }, 100)).toEqual({ dpi: 0.5, tvpi: 1.5 });
    expect(lpMultiples({ paidIn: 100, distributed: 50 }, null)).toEqual({ dpi: 0.5, tvpi: null });
    expect(lpMultiples({ paidIn: 0, distributed: 0 }, 0)).toEqual({ dpi: null, tvpi: null });
  });

  it("never lets a call exceed the commitment", () => {
    expect(callableAmount({ commitment: 100, called: 40 })).toBe(60);
    expect(callableAmount({ commitment: 100, called: 120 })).toBe(0);
  });
});
