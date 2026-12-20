import { describe, expect, it } from "vitest";
import {
  LOGGABLE_CHANNELS,
  addDays,
  daysBetween,
  hasReply,
  isAwaitingReply,
  isOverdue,
  reminderDedupeKey,
  reminderRunAt,
  submissionKpis,
  type SubmissionStatus,
} from "./submission-rules";

const row = (status: SubmissionStatus, submittedOn: string, respondedOn: string | null = null) => ({
  status,
  submittedOn,
  respondedOn,
});

describe("calendar days", () => {
  it("counts whole days across months and DST changes", () => {
    expect(daysBetween("2026-03-20", "2026-04-03")).toBe(14);
    expect(daysBetween("2026-10-20", "2026-11-03")).toBe(14);
    expect(daysBetween("2026-12-11", "2026-12-10")).toBe(-1);
  });
  it("adds days", () => {
    expect(addDays("2026-12-25", 14)).toBe("2027-01-08");
  });
  it("rejects non-dates", () => {
    expect(() => daysBetween("11/12/2026", "2026-12-11")).toThrow(RangeError);
  });
});

describe("reply state", () => {
  it("awaits a reply while submitted or opened with no response date", () => {
    expect(isAwaitingReply(row("submitted", "2026-12-01"))).toBe(true);
    expect(isAwaitingReply(row("opened", "2026-12-01"))).toBe(true);
    expect(isAwaitingReply(row("opened", "2026-12-01", "2026-12-05"))).toBe(false);
    expect(isAwaitingReply(row("no_response", "2026-12-01"))).toBe(false);
  });
  it("counts replies by status or response date", () => {
    expect(hasReply(row("meeting", "2026-12-01"))).toBe(true);
    expect(hasReply(row("submitted", "2026-12-01", "2026-12-04"))).toBe(true);
    expect(hasReply(row("no_response", "2026-12-01"))).toBe(false);
  });
});

describe("isOverdue", () => {
  it("flags unanswered submissions from 14 days on", () => {
    expect(isOverdue(row("submitted", "2026-11-27"), "2026-12-10")).toBe(false);
    expect(isOverdue(row("submitted", "2026-11-27"), "2026-12-11")).toBe(true);
  });
  it("ignores answered submissions", () => {
    expect(isOverdue(row("passed", "2026-10-01", "2026-10-20"), "2026-12-11")).toBe(false);
  });
});

describe("reminder schedule", () => {
  it("runs at 09:00 UTC on the 14th day after the submission date", () => {
    expect(reminderRunAt("2026-12-11")).toEqual(new Date("2026-12-25T09:00:00Z"));
  });
  it("dedupes per submission and date", () => {
    expect(reminderDedupeKey("s1", "2026-12-11")).toBe("raise.submission_reminder:s1:2026-12-11");
    expect(reminderDedupeKey("s1", "2026-12-12")).not.toBe(reminderDedupeKey("s1", "2026-12-11"));
  });
});

describe("submissionKpis", () => {
  it("summarises the tracker", () => {
    const rows = [
      row("submitted", "2026-11-01"),
      row("opened", "2026-12-08"),
      row("replied", "2026-11-10", "2026-11-12"),
      row("meeting", "2026-11-15", "2026-11-20"),
    ];
    expect(submissionKpis(rows, "2026-12-11")).toEqual({ total: 4, replies: 2, replyRate: 0.5, meetings: 1, overdue: 1 });
  });
  it("has no reply rate without submissions", () => {
    expect(submissionKpis([], "2026-12-11").replyRate).toBeNull();
  });
});

describe("LOGGABLE_CHANNELS", () => {
  it("leaves RoundPath form submissions to the form", () => {
    expect(LOGGABLE_CHANNELS).not.toContain("roundpath_form");
  });
});
