import { describe, expect, it } from "vitest";
import type { GateId } from "@/lib/taxonomy";
import {
  GATE_CHECKLIST,
  GATE_ORDER,
  addBusinessDays,
  canWithdraw,
  checkAssignment,
  checkOverrideReason,
  checkRereview,
  checkSecondReader,
  checkSign,
  effectivePromise,
  gateDueAt,
  gradeDistance,
  isChecklistComplete,
  isDisagreement,
  isSampledRelease,
  lateRefundCents,
  openGate,
  pauseClock,
  planSendBack,
  promisedAtFor,
  resumeClock,
  slaStatus,
  withdrawalRefundCents,
  type GateState,
} from "./rules";

const HOUR = 3_600_000;

/** Six gates; the first `signed` are signed by "signer-<gate>", each assigned to "rev-<gate>". */
function gates(signed: number, overrides: Partial<Record<GateId, Partial<GateState>>> = {}): GateState[] {
  return GATE_ORDER.map((gate, i) => ({
    gate,
    status: i < signed ? "signed" : "pending",
    assigneeId: `rev-${gate}`,
    signedBy: i < signed ? `rev-${gate}` : null,
    ...overrides[gate],
  }));
}

const fullChecklist = (gate: GateId) => Object.fromEntries(GATE_CHECKLIST[gate].map((item) => [item.key, true]));

describe("openGate", () => {
  it("is the first unsigned gate, or null once all six are signed", () => {
    expect(openGate(gates(0))).toBe("G1");
    expect(openGate(gates(3))).toBe("G4");
    expect(openGate(gates(6))).toBeNull();
  });

  it("treats a sent-back gate as open", () => {
    expect(openGate(gates(1, { G2: { status: "sent_back" } }))).toBe("G2");
  });
});

describe("checkAssignment", () => {
  const analyst = { userId: "ana", role: "analyst" as const, active: true };

  it("needs the gate's role and an active reviewer", () => {
    expect(checkAssignment({ gate: "G1", reviewer: analyst, gates: gates(0) })).toEqual({ ok: true });
    expect(checkAssignment({ gate: "G3", reviewer: analyst, gates: gates(0) }).ok).toBe(false);
    expect(checkAssignment({ gate: "G1", reviewer: { ...analyst, active: false }, gates: gates(0) }).ok).toBe(false);
  });

  it("stops one person holding two gates on an order", () => {
    const held = gates(0, { G1: { assigneeId: "ana" } });
    const result = checkAssignment({ gate: "G2", reviewer: analyst, gates: held });
    expect(result).toEqual({ ok: false, reason: expect.stringContaining("G1") });
  });

  it("counts a past signature as holding the gate", () => {
    const signedEarlier = gates(1, { G1: { assigneeId: "someone-else", signedBy: "ana" } });
    expect(checkAssignment({ gate: "G2", reviewer: analyst, gates: signedEarlier }).ok).toBe(false);
  });

  it("lets the same partner hold G5 and G6", () => {
    const partner = { userId: "pat", role: "partner" as const, active: true };
    const held = gates(4, { G5: { assigneeId: "pat" } });
    expect(checkAssignment({ gate: "G6", reviewer: partner, gates: held })).toEqual({ ok: true });
  });

  it("allows reassigning the same gate to its current holder", () => {
    const held = gates(0, { G1: { assigneeId: "ana" } });
    expect(checkAssignment({ gate: "G1", reviewer: analyst, gates: held })).toEqual({ ok: true });
  });
});

describe("checkSign", () => {
  const base = { hasOpenQuestion: false };

  it("signs the open gate by its assignee with a full checklist", () => {
    expect(checkSign({ ...base, gate: "G1", userId: "rev-G1", gates: gates(0), checklist: fullChecklist("G1") })).toEqual({ ok: true });
  });

  it("refuses a gate that isn't open, someone else, or an incomplete checklist", () => {
    expect(checkSign({ ...base, gate: "G2", userId: "rev-G2", gates: gates(0), checklist: fullChecklist("G2") }).ok).toBe(false);
    expect(checkSign({ ...base, gate: "G1", userId: "intruder", gates: gates(0), checklist: fullChecklist("G1") }).ok).toBe(false);
    expect(checkSign({ ...base, gate: "G1", userId: "rev-G1", gates: gates(0), checklist: { material_complete: true } }).ok).toBe(false);
  });

  it("waits while a question to the founder is open", () => {
    const result = checkSign({ gate: "G1", userId: "rev-G1", gates: gates(0), checklist: fullChecklist("G1"), hasOpenQuestion: true });
    expect(result).toEqual({ ok: false, reason: expect.stringContaining("question") });
  });

  it("needs the partner's own recommendation and a verdict at G5", () => {
    const input = { ...base, gate: "G5" as const, userId: "rev-G5", gates: gates(4), checklist: fullChecklist("G5") };
    expect(checkSign({ ...input, recommendation: "Fine.", verdict: "conditional" }).ok).toBe(false);
    expect(checkSign({ ...input, recommendation: "Strong team, but the model overstates retention.", verdict: null }).ok).toBe(false);
    expect(checkSign({ ...input, recommendation: "Strong team, but the model overstates retention.", verdict: "conditional" })).toEqual({ ok: true });
  });
});

describe("isChecklistComplete", () => {
  it("needs every item ticked", () => {
    expect(isChecklistComplete("G6", { no_other_client_data: true })).toBe(false);
    expect(isChecklistComplete("G6", fullChecklist("G6"))).toBe(true);
  });
});

describe("planSendBack", () => {
  it("reopens the target gate and resets the gates after it up to the open one", () => {
    const result = planSendBack(gates(3), "G4", "G2");
    expect(result).toEqual({
      ok: true,
      resets: [
        { gate: "G2", status: "sent_back" },
        { gate: "G3", status: "pending" },
        { gate: "G4", status: "pending" },
      ],
    });
  });

  it("can send the open gate back to itself", () => {
    expect(planSendBack(gates(2), "G3", "G3")).toEqual({ ok: true, resets: [{ gate: "G3", status: "sent_back" }] });
  });

  it("refuses a later target or a gate that isn't open", () => {
    expect(planSendBack(gates(2), "G3", "G4").ok).toBe(false);
    expect(planSendBack(gates(2), "G2", "G1").ok).toBe(false);
  });
});

describe("business days and promises", () => {
  // Friday 11 December 2026, 10:00 UTC.
  const friday = new Date(Date.UTC(2026, 11, 11, 10));

  it("skips weekends", () => {
    expect(addBusinessDays(friday, 1).toISOString()).toBe("2026-12-14T10:00:00.000Z");
    expect(addBusinessDays(friday, 5).toISOString()).toBe("2026-12-18T10:00:00.000Z");
    expect(addBusinessDays(friday, 0).toISOString()).toBe(friday.toISOString());
  });

  it("promises 5 business days up to seed and 10 from Series A", () => {
    expect(promisedAtFor("seed", friday).toISOString()).toBe("2026-12-18T10:00:00.000Z");
    expect(promisedAtFor("series_a", friday).toISOString()).toBe("2026-12-25T10:00:00.000Z");
  });

  it("dates a gate by its target, never past the promise", () => {
    expect(gateDueAt("G2", friday, null).toISOString()).toBe("2026-12-15T10:00:00.000Z");
    expect(gateDueAt("G6", friday, null).toISOString()).toBe("2026-12-11T23:59:59.999Z");
    const promise = new Date(Date.UTC(2026, 11, 14, 9));
    expect(gateDueAt("G2", friday, promise)).toEqual(promise);
  });
});

describe("delivery clock", () => {
  const promisedAt = new Date(Date.UTC(2026, 11, 18, 10));
  const now = new Date(Date.UTC(2026, 11, 15, 10));

  it("moves the promise out by past and running pauses", () => {
    expect(effectivePromise({ promisedAt, pausedMs: 2 * HOUR, clockPausedAt: null }, now)?.getTime()).toBe(promisedAt.getTime() + 2 * HOUR);
    const pausedAt = new Date(now.getTime() - 3 * HOUR);
    expect(effectivePromise({ promisedAt, pausedMs: 0, clockPausedAt: pausedAt }, now)?.getTime()).toBe(promisedAt.getTime() + 3 * HOUR);
    expect(effectivePromise({ promisedAt: null, pausedMs: 0, clockPausedAt: null }, now)).toBeNull();
  });

  it("pauses once and adds the paused time when resumed", () => {
    expect(pauseClock({ promisedAt, pausedMs: 0, clockPausedAt: null }, now)).toEqual({ clockPausedAt: now });
    expect(pauseClock({ promisedAt, pausedMs: 0, clockPausedAt: now }, now)).toBeNull();
    const later = new Date(now.getTime() + 5 * HOUR);
    expect(resumeClock({ promisedAt, pausedMs: HOUR, clockPausedAt: now }, later)).toEqual({ clockPausedAt: null, pausedMs: 6 * HOUR });
    expect(resumeClock({ promisedAt, pausedMs: 0, clockPausedAt: null }, later)).toBeNull();
  });

  it("turns amber within 24 hours and late after the promise", () => {
    const clock = { promisedAt, pausedMs: 0, clockPausedAt: null };
    expect(slaStatus(clock, now)).toBe("on_track");
    expect(slaStatus(clock, new Date(promisedAt.getTime() - 23 * HOUR))).toBe("due_soon");
    expect(slaStatus(clock, new Date(promisedAt.getTime() + HOUR))).toBe("late");
    expect(slaStatus({ ...clock, clockPausedAt: now }, now)).toBe("paused");
    expect(slaStatus({ promisedAt: null, pausedMs: 0, clockPausedAt: null }, now)).toBeNull();
  });
});

describe("refunds and withdrawals", () => {
  it("refunds in full before G1 is signed and half after", () => {
    expect(withdrawalRefundCents(150_000, false)).toBe(150_000);
    expect(withdrawalRefundCents(150_000, true)).toBe(75_000);
  });

  it("allows withdrawal until release", () => {
    expect(canWithdraw("in_review")).toBe(true);
    expect(canWithdraw("questions")).toBe(true);
    expect(canWithdraw("released")).toBe(false);
    expect(canWithdraw("withdrawn")).toBe(false);
  });

  it("refunds a quarter when released after the promise, pauses included", () => {
    const promisedAt = new Date(Date.UTC(2026, 11, 18, 10));
    const late = new Date(promisedAt.getTime() + HOUR);
    expect(lateRefundCents(250_000, late, { promisedAt, pausedMs: 0, clockPausedAt: null })).toBe(62_500);
    expect(lateRefundCents(250_000, late, { promisedAt, pausedMs: 2 * HOUR, clockPausedAt: null })).toBe(0);
    expect(lateRefundCents(250_000, promisedAt, { promisedAt, pausedMs: 0, clockPausedAt: null })).toBe(0);
  });
});

describe("checkRereview", () => {
  const releasedAt = new Date(Date.UTC(2026, 9, 1));
  const within = new Date(releasedAt.getTime() + 59 * 24 * HOUR);
  const after = new Date(releasedAt.getTime() + 61 * 24 * HOUR);

  it("allows one free re-review within 60 days of release", () => {
    expect(checkRereview({ releasedAt, now: within, isRereview: false, alreadyRequested: false })).toEqual({ ok: true });
    expect(checkRereview({ releasedAt, now: after, isRereview: false, alreadyRequested: false }).ok).toBe(false);
    expect(checkRereview({ releasedAt, now: within, isRereview: false, alreadyRequested: true }).ok).toBe(false);
    expect(checkRereview({ releasedAt, now: within, isRereview: true, alreadyRequested: false }).ok).toBe(false);
    expect(checkRereview({ releasedAt: null, now: within, isRereview: false, alreadyRequested: false }).ok).toBe(false);
  });
});

describe("overrides and quality sampling", () => {
  it("needs an override reason of at least 20 characters", () => {
    expect(checkOverrideReason("Too high.").ok).toBe(false);
    expect(checkOverrideReason("Retention data covers only two cohorts.")).toEqual({ ok: true });
  });

  it("samples every tenth release", () => {
    expect([1, 9, 10, 11, 20].map(isSampledRelease)).toEqual([false, false, true, false, true]);
    expect(isSampledRelease(0)).toBe(false);
  });

  it("needs a second partner who didn't sign G5 or G6", () => {
    const signed = gates(6, { G5: { signedBy: "pat" }, G6: { signedBy: "pat" } });
    expect(checkSecondReader({ reviewer: { userId: "pat", role: "partner", active: true }, gates: signed }).ok).toBe(false);
    expect(checkSecondReader({ reviewer: { userId: "sam", role: "partner", active: true }, gates: signed })).toEqual({ ok: true });
    expect(checkSecondReader({ reviewer: { userId: "ana", role: "analyst", active: true }, gates: signed }).ok).toBe(false);
  });

  it("measures grade distance and flags gaps over one grade", () => {
    expect(gradeDistance("A", "B")).toBe(2);
    expect(gradeDistance("B", "B+")).toBe(1);
    expect(isDisagreement(gradeDistance("B", "B+"))).toBe(false);
    expect(isDisagreement(gradeDistance("A", "B"))).toBe(true);
  });
});
