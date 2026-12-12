import { describe, expect, it } from "vitest";
import {
  computeRunway,
  expectedPeriod,
  isPeriod,
  periodChoices,
  periodLabel,
  periodsEndingWith,
  reminderDue,
  remindersOpen,
  runwayAlert,
  runwayLabel,
  shiftPeriod,
  updateStatus,
  withinEditWindow,
} from "./updates-rules";

describe("periods", () => {
  it("validates YYYY-MM", () => {
    expect(isPeriod("2026-11")).toBe(true);
    expect(isPeriod("2026-13")).toBe(false);
    expect(isPeriod("2026-1")).toBe(false);
    expect(isPeriod("2026-11-01")).toBe(false);
  });

  it("shifts across years", () => {
    expect(shiftPeriod("2026-01", -1)).toBe("2025-12");
    expect(shiftPeriod("2025-12", 1)).toBe("2026-01");
    expect(shiftPeriod("2026-06", -18)).toBe("2024-12");
  });

  it("expects last month's update", () => {
    expect(expectedPeriod("2026-12-12")).toBe("2026-11");
    expect(expectedPeriod("2027-01-03")).toBe("2026-12");
  });

  it("labels and lists periods", () => {
    expect(periodLabel("2026-11")).toBe("Nov 2026");
    const choices = periodChoices("2026-12-12");
    expect(choices[0]).toBe("2026-12");
    expect(choices[1]).toBe("2026-11");
    expect(choices).toHaveLength(24);
    expect(periodsEndingWith("2026-02", 3)).toEqual(["2025-12", "2026-01", "2026-02"]);
  });
});

describe("runway", () => {
  it("divides cash by monthly burn, to one decimal", () => {
    expect(computeRunway(1_000_000, 120_000)).toBe(8.3);
    expect(computeRunway(0, 50_000)).toBe(0);
  });

  it("is unknown without burn, without cash or when not burning", () => {
    expect(computeRunway(null, 10)).toBeNull();
    expect(computeRunway(100, null)).toBeNull();
    expect(computeRunway(100, 0)).toBeNull();
    expect(computeRunway(100, -20)).toBeNull();
  });

  it("flags under six months", () => {
    expect(runwayAlert(5.9)).toBe(true);
    expect(runwayAlert(6)).toBe(false);
    expect(runwayAlert(null)).toBe(false);
  });

  it("labels months", () => {
    expect(runwayLabel(8.25)).toBe("8.3 months");
    expect(runwayLabel(1)).toBe("1 month");
    expect(runwayLabel(null)).toBe("–");
  });
});

describe("updateStatus", () => {
  const company = { updatesEnabled: true, addedOn: "2026-01-10", latestPeriod: "2026-10" };

  it("is on time once last month is in", () => {
    expect(updateStatus({ ...company, latestPeriod: "2026-11" }, "2026-12-20")).toBe("on_time");
    expect(updateStatus({ ...company, latestPeriod: "2026-12" }, "2026-12-20")).toBe("on_time");
  });

  it("is due early in the month and overdue from the 15th", () => {
    expect(updateStatus(company, "2026-12-14")).toBe("due");
    expect(updateStatus(company, "2026-12-15")).toBe("overdue");
    expect(updateStatus({ ...company, latestPeriod: null }, "2026-12-20")).toBe("overdue");
  });

  it("gives companies added this month until next month", () => {
    expect(updateStatus({ ...company, addedOn: "2026-12-02", latestPeriod: null }, "2026-12-20")).toBe("due");
  });

  it("is off when updates are turned off", () => {
    expect(updateStatus({ ...company, updatesEnabled: false, latestPeriod: "2026-11" }, "2026-12-20")).toBe("off");
  });
});

describe("edit window and reminders", () => {
  it("allows edits for 30 days", () => {
    const sent = new Date("2026-11-01T10:00:00Z");
    expect(withinEditWindow(sent, new Date("2026-12-01T10:00:00Z"))).toBe(true);
    expect(withinEditWindow(sent, new Date("2026-12-01T10:00:01Z"))).toBe(false);
  });

  it("opens reminders on the 5th", () => {
    expect(remindersOpen("2026-12-04")).toBe(false);
    expect(remindersOpen("2026-12-05")).toBe(true);
  });

  it("sends at most weekly, by calendar day", () => {
    const last = new Date("2026-12-05T09:30:00Z");
    expect(reminderDue(null, last)).toBe(true);
    expect(reminderDue(last, new Date("2026-12-11T23:59:00Z"))).toBe(false);
    expect(reminderDue(last, new Date("2026-12-12T08:00:00Z"))).toBe(true);
  });
});
