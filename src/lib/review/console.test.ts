import { describe, expect, it } from "vitest";
import type { GateId } from "@/lib/taxonomy";
import {
  alertKey,
  alertsToSend,
  allGates,
  compareByPromise,
  consoleStateLabel,
  customerNoun,
  eligibleAssignees,
  isRecommendation,
  matchesFilter,
  nextGate,
  orderCustomer,
  originLabel,
  questionEmail,
  sendBackMessage,
  slaAlertEmail,
  utcStamp,
  type QueueEntry,
} from "./console";
import { GATE_ORDER, type GateState } from "./rules";

const HOUR = 3_600_000;
const NOW = new Date("2026-12-14T12:00:00Z");

const blank = (gate: GateId): GateState => ({ gate, status: "pending", assigneeId: null, signedBy: null });

function entry(gates: Partial<Record<GateId, Partial<GateState>>>, promisedAt: Date | null, createdAt = NOW): QueueEntry {
  return {
    clock: { promisedAt, pausedMs: 0, clockPausedAt: null },
    createdAt,
    gates: GATE_ORDER.map((gate) => ({ ...blank(gate), ...gates[gate] })),
  };
}

describe("allGates", () => {
  it("fills the gates without a row, in gate order", () => {
    const rows: GateState[] = [{ gate: "G3", status: "pending", assigneeId: "fm", signedBy: null }];
    const gates = allGates(rows, blank);
    expect(gates.map((g) => g.gate)).toEqual(GATE_ORDER);
    expect(gates[2]?.assigneeId).toBe("fm");
    expect(gates[0]).toEqual(blank("G1"));
  });
});

describe("eligibleAssignees", () => {
  const reviewers = [
    { userId: "ana", role: "analyst" as const },
    { userId: "bo", role: "analyst" as const },
    { userId: "pia", role: "partner" as const },
    { userId: "paul", role: "partner" as const },
  ];
  const gates = GATE_ORDER.map((gate) => ({
    ...blank(gate),
    ...(gate === "G1" ? { status: "signed" as const, assigneeId: "ana", signedBy: "ana" } : {}),
    ...(gate === "G5" ? { assigneeId: "pia" } : {}),
  }));

  it("keeps the gate's role and drops whoever holds or signed another gate", () => {
    expect(eligibleAssignees("G2", reviewers, gates).map((r) => r.userId)).toEqual(["bo"]);
  });

  it("lets the G5 partner hold G6 too", () => {
    expect(eligibleAssignees("G6", reviewers, gates).map((r) => r.userId)).toEqual(["pia", "paul"]);
  });

  it("keeps the current holder of the gate itself", () => {
    expect(eligibleAssignees("G5", reviewers, gates).map((r) => r.userId)).toEqual(["pia", "paul"]);
  });
});

describe("nextGate", () => {
  it("steps through the gates and ends after G6", () => {
    expect(nextGate("G1")).toBe("G2");
    expect(nextGate("G5")).toBe("G6");
    expect(nextGate("G6")).toBeNull();
  });
});

describe("matchesFilter", () => {
  const order = entry({ G1: { status: "signed", assigneeId: "ana", signedBy: "ana" }, G2: { assigneeId: null }, G3: { assigneeId: "fm" } }, NOW);

  it("mine: any unsigned gate I hold", () => {
    expect(matchesFilter(order, "mine", "fm")).toBe(true);
    expect(matchesFilter(order, "mine", "ana")).toBe(false);
  });

  it("unassigned: the open gate has nobody", () => {
    expect(matchesFilter(order, "unassigned", "x")).toBe(true);
    expect(matchesFilter(entry({ G1: { assigneeId: "ana" } }, NOW), "unassigned", "x")).toBe(false);
  });

  it("all: everything", () => {
    expect(matchesFilter(order, "all", "x")).toBe(true);
  });
});

describe("compareByPromise", () => {
  it("sorts by effective promise, paused time included, and puts orders without one last", () => {
    const soon = entry({}, new Date(NOW.getTime() + 2 * HOUR));
    const paused = { ...entry({}, new Date(NOW.getTime() + HOUR)), clock: { promisedAt: new Date(NOW.getTime() + HOUR), pausedMs: 5 * HOUR, clockPausedAt: null } };
    const none = entry({}, null, new Date(NOW.getTime() - HOUR));
    const noneNewer = entry({}, null);
    const sorted = [none, paused, noneNewer, soon].sort(compareByPromise(NOW));
    expect(sorted).toEqual([soon, paused, none, noneNewer]);
  });
});

describe("isRecommendation", () => {
  it("accepts only engine recommendations", () => {
    expect(isRecommendation("proceed_to_diligence")).toBe(true);
    expect(isRecommendation("maybe")).toBe(false);
    expect(isRecommendation(null)).toBe(false);
  });
});

describe("messages", () => {
  it("tells the founder where the work went back to and why", () => {
    expect(sendBackMessage("G3", "G2", " The churn claim has no source in the deck. ")).toBe(
      "The review team sent your evaluation back a step: G3 Financial audit went back to G2 Claims for more work. Why: The churn claim has no source in the deck.",
    );
    expect(sendBackMessage("G2", "G2", "Two claims need their page numbers.")).toContain("G2 Claims is being redone");
  });

  it("links the founder to the order from the question email", () => {
    const email = questionEmail({
      company: "Acme",
      gate: "G3",
      question: "Which churn figure is right?",
      url: "https://app/x",
      customer: { kind: "founder" },
    });
    expect(email.subject).toBe("A question about your Acme evaluation");
    expect(email.text).toContain("G3 Financial audit");
    expect(email.text).toContain("Which churn figure is right?");
    expect(email.text.endsWith("https://app/x")).toBe(true);
  });

  it("asks the investor on the application page for a review they requested", () => {
    const email = questionEmail({
      company: "Acme",
      gate: "G2",
      question: "Is the pilot signed?",
      url: "https://app/w/northfield/portfolio/applications/1",
      customer: orderCustomer("inbound_application", "Northfield Capital"),
    });
    expect(email.subject).toBe("A question about the review of Acme");
    expect(email.text).toContain("Premium review you requested");
    expect(email.text).toContain("Answer it on the application page.");
  });

  it("names who a review is for", () => {
    const investor = orderCustomer("inbound_application", "Northfield Capital");
    expect(originLabel(investor)).toBe("Inbound application for Northfield Capital");
    expect(originLabel(orderCustomer("founder", "Acme"))).toBeNull();
    expect(customerNoun(investor)).toBe("investor");
    expect(consoleStateLabel("questions", investor)).toBe("Waiting on investor");
    expect(consoleStateLabel("questions", { kind: "founder" })).toBe("Waiting on founder");
    expect(consoleStateLabel("shared", investor)).toBe("Released, shared");
  });

  it("formats alert times in UTC", () => {
    expect(utcStamp(new Date("2026-12-14T09:05:00Z"))).toBe("14 Dec 2026, 09:05 UTC");
  });

  it("summarises late and due-soon orders for the leads", () => {
    const email = slaAlertEmail([
      { company: "Acme", state: "late", promise: NOW, gate: "G4", assigneeName: "Val", url: "https://app/review/orders/1" },
      { company: "Beta", state: "due_soon", promise: NOW, gate: "G1", assigneeName: null, url: "https://app/review/orders/2" },
    ]);
    expect(email.subject).toBe("Premium reviews: 1 late, 1 due within 24 hours");
    expect(email.text).toContain("Acme: late");
    expect(email.text).toContain("G1 Scoping, unassigned");
  });
});

describe("alertsToSend", () => {
  const order = (id: string, hoursLeft: number, paused = false) => ({
    id,
    clock: {
      promisedAt: new Date(NOW.getTime() + hoursLeft * HOUR),
      pausedMs: 0,
      clockPausedAt: paused ? new Date(NOW.getTime() - HOUR) : null,
    },
  });

  it("picks due-soon and late orders, skipping paused ones and alerts already sent", () => {
    const orders = [order("a", 10), order("b", -2), order("c", 48), order("d", 5, true), order("e", 3)];
    const due = alertsToSend(orders, new Set([alertKey("e", "due_soon")]), NOW);
    expect(due.map((o) => [o.id, o.state])).toEqual([
      ["a", "due_soon"],
      ["b", "late"],
    ]);
  });

  it("alerts again when a due-soon order turns late", () => {
    const due = alertsToSend([order("a", -1)], new Set([alertKey("a", "due_soon")]), NOW);
    expect(due.map((o) => o.state)).toEqual(["late"]);
  });
});
