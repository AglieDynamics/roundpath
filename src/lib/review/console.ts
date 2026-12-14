/**
 * The reviewer console's view of the Premium review: which orders it shows, who each is for,
 * an order's six gate rows, queue order and filters, and the words of the messages and emails
 * it sends. Decisions (who may sign, send back, override) stay in `./rules`. Pure: tested
 * without a database.
 */
import { RECOMMENDATIONS, type Grade, type Recommendation } from "@/lib/evaluate/engine";
import type { OrderSource } from "@/lib/evaluate/tiers";
import type { GateId } from "@/lib/taxonomy";
import {
  checkAssignment,
  effectivePromise,
  GATE_ORDER,
  gateName,
  openGate,
  slaStatus,
  type DeliveryClock,
  type GateState,
  type OrderState,
  type SlaStatus,
  type StaffRole,
} from "./rules";

/** Orders the review team is working on. */
export const IN_REVIEW_STATES = ["ai_draft", "in_review", "questions"] as const satisfies readonly OrderState[];
/** States in which gates can be worked: G1 is assigned and the order is with the team. */
export const WORKING_STATES = ["in_review", "questions"] as const satisfies readonly OrderState[];
export const RELEASED_STATES = ["released", "shared"] as const satisfies readonly OrderState[];
/**
 * Everything the console can open. A withdrawn order still opens, read-only, so a reviewer
 * with it on screen sees what happened; the queue and the released tab never list it.
 * Ordered and failed orders never reach the console.
 */
export const CONSOLE_STATES = [...IN_REVIEW_STATES, ...RELEASED_STATES, "withdrawn"] as const satisfies readonly OrderState[];
export type ConsoleState = (typeof CONSOLE_STATES)[number];

/** The released tab lists reports released in this many days. */
export const RELEASED_TAB_DAYS = 60;

/**
 * Who a review is for: the founder who ordered their own evaluation, or the investor who asked
 * for a review of an inbound application (named, so reviewers know whose application it is).
 * Reviewers' questions and notes go to them.
 */
export type OrderCustomer = { kind: "founder" } | { kind: "investor"; workspaceName: string };

export function orderCustomer(source: OrderSource, workspaceName: string): OrderCustomer {
  return source === "inbound_application" ? { kind: "investor", workspaceName } : { kind: "founder" };
}

/** "founder" or "investor", for the console's sentences about who sees what. */
export function customerNoun(customer: OrderCustomer): "founder" | "investor" {
  return customer.kind;
}

/** The line that marks an investor's inbound application in the queue and on the order; null for a founder's order. */
export function originLabel(customer: OrderCustomer): string | null {
  return customer.kind === "investor" ? `Inbound application for ${customer.workspaceName}` : null;
}

const CONSOLE_STATE_LABEL: Record<Exclude<ConsoleState, "questions">, string> = {
  ai_draft: "AI draft",
  in_review: "In review",
  released: "Released",
  shared: "Released, shared",
  withdrawn: "Withdrawn",
};

export function consoleStateLabel(state: ConsoleState, customer: OrderCustomer): string {
  return state === "questions" ? `Waiting on ${customerNoun(customer)}` : CONSOLE_STATE_LABEL[state];
}

/** A send-back's reason is shown to the founder, so it needs a real sentence. */
export const SEND_BACK_REASON_MIN_LENGTH = 20;

/** Report grades, best first, for the quality second read. */
export const GRADES = ["A", "B+", "B", "C", "D"] as const satisfies readonly Grade[];

export type InReviewState = (typeof IN_REVIEW_STATES)[number];

export function isWorkingState(state: OrderState): boolean {
  return (WORKING_STATES as readonly OrderState[]).includes(state);
}

export function isInReview(state: OrderState): state is InReviewState {
  return (IN_REVIEW_STATES as readonly OrderState[]).includes(state);
}

export function isConsoleState(state: OrderState): state is ConsoleState {
  return (CONSOLE_STATES as readonly OrderState[]).includes(state);
}

export function isRecommendation(value: string | null | undefined): value is Recommendation {
  return value != null && (RECOMMENDATIONS as readonly string[]).includes(value);
}

export function gateLabel(gate: GateId): string {
  return `${gate} ${gateName(gate)}`;
}

/** The gate after this one, or null after G6. */
export function nextGate(gate: GateId): GateId | null {
  return GATE_ORDER[GATE_ORDER.indexOf(gate) + 1] ?? null;
}

/** An order's six gates in order. Gates without a row yet are pending and unassigned (`blank`). */
export function allGates<T extends GateState>(rows: readonly T[], blank: (gate: GateId) => T): T[] {
  const byGate = new Map(rows.map((row) => [row.gate, row]));
  return GATE_ORDER.map((gate) => byGate.get(gate) ?? blank(gate));
}

/**
 * The active reviewers a lead may give this gate to, by `checkAssignment`: the gate's role,
 * and nobody who holds or signed another gate on the order (G5 with G6 excepted).
 */
export function eligibleAssignees<T extends { userId: string; role: StaffRole }>(gate: GateId, reviewers: readonly T[], gates: readonly GateState[]): T[] {
  return reviewers.filter((reviewer) => checkAssignment({ gate, reviewer: { ...reviewer, active: true }, gates }).ok);
}

// ---------- queue ----------

export type QueueFilter = "all" | "mine" | "unassigned";

export const QUEUE_FILTERS: readonly { value: QueueFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "mine", label: "Assigned to me" },
  { value: "unassigned", label: "Unassigned" },
];

export function isQueueFilter(value: unknown): value is QueueFilter {
  return QUEUE_FILTERS.some((f) => f.value === value);
}

export type QueueEntry = { clock: DeliveryClock; createdAt: Date; gates: readonly GateState[] };

/**
 * "Assigned to me": the reviewer holds a gate on the order that isn't signed yet.
 * "Unassigned": nobody holds the open gate, so a lead has to act.
 */
export function matchesFilter(entry: QueueEntry, filter: QueueFilter, userId: string): boolean {
  if (filter === "mine") return entry.gates.some((g) => g.status !== "signed" && g.assigneeId === userId);
  if (filter === "unassigned") {
    const open = openGate(entry.gates);
    return open !== null && !entry.gates.find((g) => g.gate === open)?.assigneeId;
  }
  return true;
}

/** Earliest effective promise first; orders without a promise yet go last, oldest first. */
export function compareByPromise(now: Date): (a: QueueEntry, b: QueueEntry) => number {
  return (a, b) => {
    const pa = effectivePromise(a.clock, now)?.getTime() ?? Number.POSITIVE_INFINITY;
    const pb = effectivePromise(b.clock, now)?.getTime() ?? Number.POSITIVE_INFINITY;
    if (pa !== pb) return pa < pb ? -1 : 1;
    return a.createdAt.getTime() - b.createdAt.getTime();
  };
}

export const SLA_LABEL: Record<SlaStatus, string> = {
  on_track: "On track",
  due_soon: "Due soon",
  late: "Late",
  paused: "Paused",
};

// ---------- what the customer and the leads are told ----------

/** The thread note the customer sees when a gate goes back for more work. */
export function sendBackMessage(from: GateId, to: GateId, reason: string): string {
  const where = from === to ? `${gateLabel(to)} is being redone` : `${gateLabel(from)} went back to ${gateLabel(to)} for more work`;
  return `The review team sent your evaluation back a step: ${where}. Why: ${reason.trim()}`;
}

/** The email to the customer's workspace owners when a reviewer asks a question. */
export function questionEmail(input: {
  company: string;
  gate: GateId;
  question: string;
  url: string;
  customer: OrderCustomer;
}): { subject: string; text: string } {
  const investor = input.customer.kind === "investor";
  return {
    subject: investor ? `A question about the review of ${input.company}` : `A question about your ${input.company} evaluation`,
    text: [
      investor
        ? `The RoundPath reviewer working on ${gateLabel(input.gate)} of the Premium review you requested on the ${input.company} application has a question:`
        : `The RoundPath reviewer working on ${gateLabel(input.gate)} of your Premium evaluation of ${input.company} has a question:`,
      "",
      input.question.trim(),
      "",
      investor
        ? "Answer it on the application page. The delivery clock is paused until you do:"
        : "Answer it on the order page. The delivery clock is paused until you do:",
      input.url,
    ].join("\n"),
  };
}

export type AlertState = Extract<SlaStatus, "due_soon" | "late">;

export type SlaAlertItem = {
  company: string;
  state: AlertState;
  promise: Date;
  gate: GateId | null;
  assigneeName: string | null;
  url: string;
};

/** "14 Dec 2026, 14:00 UTC": emails go to reviewers in several time zones. */
export function utcStamp(value: Date): string {
  const text = value.toLocaleString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${text} UTC`;
}

export function slaAlertEmail(items: readonly SlaAlertItem[]): { subject: string; text: string } {
  const late = items.filter((i) => i.state === "late").length;
  const soon = items.length - late;
  const parts = [late > 0 ? `${late} late` : "", soon > 0 ? `${soon} due within 24 hours` : ""].filter(Boolean);
  const lines = items.map((i) => {
    const holder = i.gate ? `${gateLabel(i.gate)}, ${i.assigneeName ?? "unassigned"}` : "all gates signed";
    return `- ${i.company}: ${i.state === "late" ? "late" : "due soon"}, promised ${utcStamp(i.promise)} (${holder})\n  ${i.url}`;
  });
  return {
    subject: `Premium reviews: ${parts.join(", ")}`,
    text: ["These Premium evaluations need attention:", "", ...lines].join("\n"),
  };
}

/** The key that records an alert as sent: one per order and SLA state. */
export function alertKey(orderId: string, state: AlertState): string {
  return `${orderId}:${state}`;
}

/** Orders now due soon or late whose alert for that state hasn't been sent yet. */
export function alertsToSend<T extends { id: string; clock: DeliveryClock }>(
  orders: readonly T[],
  sent: ReadonlySet<string>,
  now: Date,
): (T & { state: AlertState; promise: Date })[] {
  return orders.flatMap((order) => {
    const state = slaStatus(order.clock, now);
    const promise = effectivePromise(order.clock, now);
    if ((state !== "due_soon" && state !== "late") || !promise || sent.has(alertKey(order.id, state))) return [];
    return [{ ...order, state, promise }];
  });
}
