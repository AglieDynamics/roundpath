import { describe, expect, it } from "vitest";
import { dueStatus } from "./due";

const today = "2026-12-11";

describe("dueStatus", () => {
  it("is empty without a due date", () => {
    expect(dueStatus(null, today)).toBeNull();
  });

  it("flags overdue dates", () => {
    expect(dueStatus("2026-12-10", today)).toEqual({ label: "Overdue, due yesterday", tone: "overdue" });
    expect(dueStatus("2026-12-01", today)).toEqual({ label: "Overdue, due 10 days ago", tone: "overdue" });
  });

  it("calls out today", () => {
    expect(dueStatus(today, today)).toEqual({ label: "Due today", tone: "today" });
  });

  it("uses relative days soon and the date further out", () => {
    expect(dueStatus("2026-12-12", today)).toEqual({ label: "Due tomorrow", tone: "upcoming" });
    expect(dueStatus("2026-12-18", today)).toEqual({ label: "Due in 7 days", tone: "upcoming" });
    expect(dueStatus("2027-02-01", today)).toEqual({ label: "Due 1 Feb 2027", tone: "upcoming" });
  });
});
