/**
 * Premium review rules: the six gates and who may hold them, signing and send-backs, the
 * delivery clock, refunds, re-reviews and quality sampling. Pure: shared by the reviewer
 * console and the founder's order page, and tested without a database.
 *
 * Business days are Monday to Friday in UTC; public holidays are not skipped.
 */
import type { Grade, Recommendation } from "@/lib/evaluate/engine";
import { GATES, STAFF_ROLE_LABEL, type CompanyStage, type GateId } from "@/lib/taxonomy";

export type StaffRole = (typeof GATES)[number]["role"];
export type GateStatus = "pending" | "signed" | "sent_back";
export type OrderState = "ordered" | "ai_draft" | "in_review" | "questions" | "released" | "shared" | "withdrawn" | "failed";

/** What the rules need to know about one gate row of an order. */
export type GateState = {
  gate: GateId;
  status: GateStatus;
  assigneeId: string | null;
  signedBy: string | null;
};

export type RuleCheck = { ok: true } | { ok: false; reason: string };

const allow: RuleCheck = { ok: true };
const deny = (reason: string): RuleCheck => ({ ok: false, reason });

export const GATE_ORDER: readonly GateId[] = GATES.map((g) => g.id);

const GATE_INFO = Object.fromEntries(GATES.map((g) => [g.id, g])) as Record<GateId, (typeof GATES)[number]>;

function gateIndex(gate: GateId): number {
  return GATE_ORDER.indexOf(gate);
}

export function gateRole(gate: GateId): StaffRole {
  return GATE_INFO[gate].role;
}

export function gateName(gate: GateId): string {
  return GATE_INFO[gate].name;
}

// ---------- checklists ----------

export type ChecklistItem = { key: string; label: string };

/** What each gate checks (the spec's "Checks" column). Every item must be ticked to sign. */
export const GATE_CHECKLIST: Record<GateId, readonly ChecklistItem[]> = {
  G1: [
    { key: "material_complete", label: "Material is complete for the stage" },
    { key: "stage_sector_rules", label: "Stage and sector rules are the right ones" },
    { key: "conflicts_declared", label: "Conflicts of interest declared" },
  ],
  G2: [{ key: "claims_matched", label: "Each material claim matched to a source or marked unverified" }],
  G3: [
    { key: "model_mechanics", label: "Model mechanics checked" },
    { key: "unit_economics", label: "Unit economics checked" },
    { key: "assumptions_benchmarked", label: "Assumptions compared with benchmarks" },
  ],
  G4: [
    { key: "method_choice", label: "Valuation method fits the company" },
    { key: "comparables_sourced", label: "Comparables set has a source for each" },
    { key: "range_sensitivity", label: "Range and sensitivity explained" },
  ],
  G5: [
    { key: "verdict_own_words", label: "Verdict and recommendation written in my own words" },
    { key: "overrides_reasoned", label: "Every score override has its reason" },
  ],
  G6: [
    { key: "no_other_client_data", label: "Nothing confidential from other clients" },
    { key: "founder_permission", label: "Founder’s permission to share is on file" },
  ],
};

export function isChecklistComplete(gate: GateId, answers: Readonly<Record<string, boolean>>): boolean {
  return GATE_CHECKLIST[gate].every((item) => answers[item.key] === true);
}

// ---------- gate order ----------

/** The gate that is open now: the first one in order that isn't signed. Null once all six are. */
export function openGate(gates: readonly GateState[]): GateId | null {
  const byId = new Map(gates.map((g) => [g.gate, g]));
  return GATE_ORDER.find((id) => byId.get(id)?.status !== "signed") ?? null;
}

/** G5 and G6 may be held by the same partner; any other pair of gates needs two people. */
function mayHoldBoth(a: GateId, b: GateId): boolean {
  return (a === "G5" && b === "G6") || (a === "G6" && b === "G5");
}

/**
 * Whether a reviewer may be assigned a gate on this order: an active roster member with the
 * gate's role who doesn't hold or hasn't signed another gate on it (G5 with G6 excepted).
 */
export function checkAssignment(input: {
  gate: GateId;
  reviewer: { userId: string; role: StaffRole; active: boolean };
  gates: readonly GateState[];
}): RuleCheck {
  const { gate, reviewer, gates } = input;
  if (!reviewer.active) return deny("This reviewer is no longer on the active roster.");
  if (reviewer.role !== gateRole(gate)) {
    return deny(`${gate} ${gateName(gate)} needs a reviewer with the ${STAFF_ROLE_LABEL[gateRole(gate)].toLowerCase()} role.`);
  }
  const conflict = gates.find(
    (g) => g.gate !== gate && (g.assigneeId === reviewer.userId || g.signedBy === reviewer.userId) && !mayHoldBoth(g.gate, gate),
  );
  if (conflict) return deny(`This reviewer already holds ${conflict.gate} on this order; one person can’t sign two gates, except G5 and G6.`);
  return allow;
}

export const RECOMMENDATION_MIN_LENGTH = 20;

/**
 * Whether a reviewer may sign a gate now: it is the open gate, they are its assignee, its
 * checklist is complete, no question to the founder is waiting, and at G5 the partner has
 * written the recommendation and picked a verdict.
 */
export function checkSign(input: {
  gate: GateId;
  userId: string;
  gates: readonly GateState[];
  checklist: Readonly<Record<string, boolean>>;
  hasOpenQuestion: boolean;
  recommendation?: string | null;
  verdict?: Recommendation | null;
}): RuleCheck {
  const { gate, userId, gates } = input;
  const current = gates.find((g) => g.gate === gate);
  if (openGate(gates) !== gate) return deny(`${gate} isn’t the open gate on this order.`);
  if (current?.assigneeId !== userId) return deny(`Only the reviewer assigned to ${gate} can sign it.`);
  if (input.hasOpenQuestion) return deny("A question to the founder is still waiting for an answer.");
  if (!isChecklistComplete(gate, input.checklist)) return deny(`Tick every ${gate} check before signing.`);
  if (gate === "G5") {
    if ((input.recommendation?.trim().length ?? 0) < RECOMMENDATION_MIN_LENGTH) {
      return deny(`Write the recommendation in your own words, at least ${RECOMMENDATION_MIN_LENGTH} characters.`);
    }
    if (!input.verdict) return deny("Pick the verdict before signing G5.");
  }
  return allow;
}

export type GateReset = { gate: GateId; status: "pending" | "sent_back" };

/**
 * Sends the open gate back to the gate that must redo the work (it may be the open gate
 * itself). That gate becomes sent back and every gate after it up to the open one goes back
 * to pending; their signatures are cleared, assignments kept. Returns the rows to update.
 */
export function planSendBack(gates: readonly GateState[], from: GateId, to: GateId): { ok: true; resets: GateReset[] } | { ok: false; reason: string } {
  if (openGate(gates) !== from) return { ok: false, reason: `${from} isn’t the open gate on this order.` };
  if (gateIndex(to) > gateIndex(from)) return { ok: false, reason: "A gate can only be sent back to itself or an earlier gate." };
  const resets: GateReset[] = GATE_ORDER.slice(gateIndex(to), gateIndex(from) + 1).map((gate) => ({
    gate,
    status: gate === to ? "sent_back" : "pending",
  }));
  return { ok: true, resets };
}

// ---------- business days and the delivery clock ----------

const DAY_MS = 86_400_000;

function isWeekend(date: Date): boolean {
  const day = date.getUTCDay();
  return day === 0 || day === 6;
}

/** `days` business days after `from`, at the same time of day. */
export function addBusinessDays(from: Date, days: number): Date {
  let result = new Date(from.getTime());
  let left = days;
  while (left > 0) {
    result = new Date(result.getTime() + DAY_MS);
    if (!isWeekend(result)) left -= 1;
  }
  return result;
}

function endOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 23, 59, 59, 999));
}

/** Business days from complete material to release: 5, or 10 at Series A and later. */
export function promiseBusinessDays(stage: CompanyStage): number {
  return stage === "pre_seed" || stage === "seed" ? 5 : 10;
}

export function promisedAtFor(stage: CompanyStage, materialCompleteAt: Date): Date {
  return addBusinessDays(materialCompleteAt, promiseBusinessDays(stage));
}

/**
 * When a gate that opens at `openedAt` is due: its target in business days (G6 by the end
 * of the same day), never later than the order's current promise.
 */
export function gateDueAt(gate: GateId, openedAt: Date, promise: Date | null): Date {
  const target = GATE_INFO[gate].targetDays;
  const due = target === 0 ? endOfUtcDay(openedAt) : addBusinessDays(openedAt, target);
  return promise && promise < due ? promise : due;
}

/** The order fields that carry the delivery clock. */
export type DeliveryClock = { promisedAt: Date | null; pausedMs: number; clockPausedAt: Date | null };

/** The promise moved out by every pause so far, including one still running. */
export function effectivePromise(clock: DeliveryClock, now: Date): Date | null {
  if (!clock.promisedAt) return null;
  const running = clock.clockPausedAt ? Math.max(0, now.getTime() - clock.clockPausedAt.getTime()) : 0;
  return new Date(clock.promisedAt.getTime() + clock.pausedMs + running);
}

/** Pauses the clock while a reviewer question waits on the founder; no change if already paused. */
export function pauseClock(clock: DeliveryClock, now: Date): Pick<DeliveryClock, "clockPausedAt"> | null {
  return clock.clockPausedAt ? null : { clockPausedAt: now };
}

/** Restarts the clock when the founder answers, adding the paused time to `pausedMs`. */
export function resumeClock(clock: DeliveryClock, now: Date): Pick<DeliveryClock, "clockPausedAt" | "pausedMs"> | null {
  if (!clock.clockPausedAt) return null;
  return { clockPausedAt: null, pausedMs: clock.pausedMs + Math.max(0, now.getTime() - clock.clockPausedAt.getTime()) };
}

export type SlaStatus = "paused" | "on_track" | "due_soon" | "late";

/** Amber ("due soon") within 24 hours of the promise; the review lead is alerted then. */
export const DUE_SOON_MS = DAY_MS;

export function slaStatus(clock: DeliveryClock, now: Date): SlaStatus | null {
  const promise = effectivePromise(clock, now);
  if (!promise) return null;
  if (clock.clockPausedAt) return "paused";
  const left = promise.getTime() - now.getTime();
  if (left < 0) return "late";
  return left <= DUE_SOON_MS ? "due_soon" : "on_track";
}

// ---------- refunds, withdrawals and re-reviews ----------

const WITHDRAWABLE: ReadonlySet<OrderState> = new Set(["ordered", "ai_draft", "in_review", "questions"]);

export function canWithdraw(state: OrderState): boolean {
  return WITHDRAWABLE.has(state);
}

/** Withdrawing before G1 is signed refunds in full; after that, half. */
export function withdrawalRefundCents(priceCents: number, g1Signed: boolean): number {
  return g1Signed ? Math.round(priceCents / 2) : priceCents;
}

/** A Premium report released after its promise refunds a quarter of the price. */
export const LATE_REFUND_SHARE = 0.25;

export function lateRefundCents(priceCents: number, releasedAt: Date, clock: DeliveryClock): number {
  const promise = effectivePromise(clock, releasedAt);
  return promise && releasedAt > promise ? Math.round(priceCents * LATE_REFUND_SHARE) : 0;
}

export const REREVIEW_WINDOW_DAYS = 60;

/** One free re-review per released Premium order, within 60 days; a re-review can't be re-reviewed. */
export function checkRereview(input: { releasedAt: Date | null; now: Date; isRereview: boolean; alreadyRequested: boolean }): RuleCheck {
  if (!input.releasedAt) return deny("A re-review is available once the report is released.");
  if (input.isRereview) return deny("This report is already a re-review.");
  if (input.alreadyRequested) return deny("The free re-review for this report has been used.");
  if (input.now.getTime() - input.releasedAt.getTime() > REREVIEW_WINDOW_DAYS * DAY_MS) {
    return deny(`The free re-review is open for ${REREVIEW_WINDOW_DAYS} days after release.`);
  }
  return allow;
}

// ---------- overrides ----------

export const OVERRIDE_REASON_MIN_LENGTH = 20;

export function checkOverrideReason(reason: string): RuleCheck {
  return reason.trim().length >= OVERRIDE_REASON_MIN_LENGTH
    ? allow
    : deny(`Give the reason in at least ${OVERRIDE_REASON_MIN_LENGTH} characters; it shows on the released report.`);
}

// ---------- quality sampling ----------

export const SAMPLE_EVERY = 10;

/** Every tenth released Premium report (by release order, 1-based) is re-read by a second partner. */
export function isSampledRelease(releaseOrdinal: number): boolean {
  return releaseOrdinal > 0 && releaseOrdinal % SAMPLE_EVERY === 0;
}

/** The second reader is an active partner who signed neither G5 nor G6 on the order. */
export function checkSecondReader(input: {
  reviewer: { userId: string; role: StaffRole; active: boolean };
  gates: readonly GateState[];
}): RuleCheck {
  const { reviewer, gates } = input;
  if (!reviewer.active || reviewer.role !== "partner") return deny("The second read needs an active partner.");
  const signedRelease = gates.some((g) => (g.gate === "G5" || g.gate === "G6") && g.signedBy === reviewer.userId);
  return signedRelease ? deny("The second read needs a partner who didn’t sign G5 or G6 on this order.") : allow;
}

const GRADE_SCALE: readonly Grade[] = ["A", "B+", "B", "C", "D"];

/** Steps between two grades on the A to D scale (0 means they agree). */
export function gradeDistance(a: Grade, b: Grade): number {
  return Math.abs(GRADE_SCALE.indexOf(a) - GRADE_SCALE.indexOf(b));
}

/** A disagreement worth logging and discussing: more than one grade apart. */
export function isDisagreement(distance: number): boolean {
  return distance > 1;
}
