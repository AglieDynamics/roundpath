import { describe, expect, it } from "vitest";
import {
  hasFreeSeat,
  inviteExpiresAt,
  inviteProblem,
  inviteState,
  inviteTokenSchema,
  keepsAnOwner,
  normalizeEmail,
  sameEmail,
  seatLimitMessage,
} from "./rules";

const NOW = new Date("2026-12-11T12:00:00Z");
const DAY = 86_400_000;

describe("emails", () => {
  it("compares emails without case or surrounding spaces", () => {
    expect(normalizeEmail("  Ana@Fund.VC ")).toBe("ana@fund.vc");
    expect(sameEmail("ANA@fund.vc", "ana@FUND.vc")).toBe(true);
    expect(sameEmail("ana@fund.vc", "ana@fund.co")).toBe(false);
  });
});

describe("invites", () => {
  const invite = { email: "Ana@fund.vc", expiresAt: inviteExpiresAt(NOW), acceptedAt: null };

  it("expire after seven days", () => {
    expect(invite.expiresAt.getTime() - NOW.getTime()).toBe(7 * DAY);
    expect(inviteState(invite, NOW)).toBe("pending");
    expect(inviteState(invite, new Date(NOW.getTime() + 7 * DAY))).toBe("expired");
    expect(inviteState({ ...invite, acceptedAt: NOW }, NOW)).toBe("accepted");
  });

  it("can be accepted only by the invited email, once, before expiry", () => {
    expect(inviteProblem(invite, "ana@FUND.vc", NOW)).toBeNull();
    expect(inviteProblem(invite, "bo@fund.vc", NOW)).toBe("wrong_email");
    expect(inviteProblem({ ...invite, acceptedAt: NOW }, "ana@fund.vc", NOW)).toBe("accepted");
    expect(inviteProblem(invite, "ana@fund.vc", new Date(NOW.getTime() + 8 * DAY))).toBe("expired");
  });
});

describe("invite tokens", () => {
  it("accept base64url tokens and reject anything else", () => {
    expect(inviteTokenSchema.safeParse("Xq3_-9aZ".repeat(5)).success).toBe(true);
    expect(inviteTokenSchema.safeParse("short").success).toBe(false);
    expect(inviteTokenSchema.safeParse("has spaces and/slashes".padEnd(30, "x")).success).toBe(false);
    expect(inviteTokenSchema.safeParse("a".repeat(101)).success).toBe(false);
  });
});

describe("seats", () => {
  it("fits people up to the seat limit, or without limit when seats is null", () => {
    expect(hasFreeSeat(5, 4)).toBe(true);
    expect(hasFreeSeat(5, 5)).toBe(false);
    expect(hasFreeSeat(null, 500)).toBe(true);
  });

  it("explains the limit per plan", () => {
    expect(seatLimitMessage("investor_fund", 5)).toBe("All 5 seats are in use. Add seats in Billing, or remove someone first.");
    expect(seatLimitMessage("investor_pro", 1)).toBe("Investor Pro includes 1 seat. Choose a plan with more seats in Billing.");
    expect(seatLimitMessage("free", 1)).toBe("The Free plan includes 1 seat. Choose a plan in Billing to invite your team.");
  });
});

describe("keepsAnOwner", () => {
  it("blocks removing or demoting the last owner", () => {
    expect(keepsAnOwner(["u1"], "u1", null)).toBe(false);
    expect(keepsAnOwner(["u1"], "u1", "member")).toBe(false);
  });

  it("allows it when another owner remains, and always allows promotions", () => {
    expect(keepsAnOwner(["u1", "u2"], "u1", "viewer")).toBe(true);
    expect(keepsAnOwner(["u1"], "u2", null)).toBe(true);
    expect(keepsAnOwner(["u1"], "u1", "owner")).toBe(true);
  });
});
