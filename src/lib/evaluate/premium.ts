/**
 * Premium orders as the customer sees them (the founder who ordered, or the investor who asked
 * for a review of an inbound application): the price by stage, where the order is followed,
 * whether it still waits for payment, its steps, its six review gates (by role until release,
 * with the signers' names after), what a withdrawal refunds, what an answer to the reviewers
 * may hold and what a free re-review may change. Pure: safe for client and server.
 */
import { z } from "zod";
import { PREMIUM_REVIEW_PRICES } from "@/lib/plans";
import {
  GATE_ORDER,
  gateName,
  gateRole,
  openGate,
  promiseBusinessDays,
  withdrawalRefundCents,
  type GateState,
  type OrderState,
} from "@/lib/review/rules";
import { COMPANY_STAGE_LABEL, STAFF_ROLE_LABEL, type CompanyStage, type GateId } from "@/lib/taxonomy";
import { dateTime } from "@/lib/format";
import { UPLOAD_RULES } from "@/lib/upload-rules";
import { RECOMMENDATION_LABEL, RECOMMENDATIONS, type InputStage, type Recommendation } from "./engine";
import { inputStageFor } from "./inputs";
import { AI_DRAFT_TARGET_MINUTES, type OrderSource } from "./tiers";

// ---------- price and promise ----------

/** The Premium price in cents for a company stage: pre-seed, seed, or Series A and later. */
export function premiumPriceCents(stage: CompanyStage): number {
  const band = stage === "pre_seed" ? 0 : stage === "seed" ? 1 : 2;
  return PREMIUM_REVIEW_PRICES[band].price * 100;
}

/** "5 business days from complete material", the delivery promise for a stage. */
export function promiseText(stage: CompanyStage): string {
  return `${promiseBusinessDays(stage)} business days from complete material`;
}

/** The order fields that say who an order is for and where they follow it. */
export type OrderOrigin = { id: string; source: OrderSource; applicationId: string | null };

/**
 * The page where the customer follows an order: the application page for a review an
 * investor requested on an inbound application, otherwise the founder's order page.
 */
export function orderPagePath(workspaceSlug: string, order: OrderOrigin): string {
  return order.source === "inbound_application" && order.applicationId
    ? `/w/${workspaceSlug}/portfolio/applications/${order.applicationId}`
    : `/w/${workspaceSlug}/raise/evaluations/${order.id}`;
}

/** An order an investor requested on an inbound application: reviewers' questions go to them. */
export function isInvestorReview(order: Pick<OrderOrigin, "source" | "applicationId">): boolean {
  return order.source === "inbound_application" && order.applicationId !== null;
}

type PaymentFields = { tier: string; state: OrderState; paidAt: Date | null; priceCents: number };

/** A paid Premium order created but not paid yet. Free re-reviews never wait for payment. */
export function awaitingPayment(order: PaymentFields): boolean {
  return order.tier === "premium" && order.state === "ordered" && order.paidAt === null && order.priceCents > 0;
}

// ---------- withdrawal ----------

export type WithdrawalTerms =
  /** Not paid yet: cancelling costs nothing and refunds nothing. */
  | { kind: "cancel" }
  | { kind: "refund"; refundCents: number; share: "full" | "half" };

/** What withdrawing an order means for the founder: full refund before G1 is signed, half after. */
export function withdrawalTerms(order: { priceCents: number; paidAt: Date | null }, g1Signed: boolean): WithdrawalTerms {
  if (order.paidAt === null || order.priceCents === 0) return { kind: "cancel" };
  return { kind: "refund", refundCents: withdrawalRefundCents(order.priceCents, g1Signed), share: g1Signed ? "half" : "full" };
}

/** What the customer confirms when withdrawing: the refund they were shown. */
export const withdrawInputSchema = z.object({ expectedRefundCents: z.number().int().nonnegative() });

// ---------- answers to reviewer questions ----------

export const ANSWER_MAX = 5000;
export const MAX_ANSWER_FILES = 10;
const EVIDENCE = UPLOAD_RULES.order_input;

/** An evidence file the customer is about to upload with an answer. */
export const beginAnswerSchema = z.object({
  filename: z.string().trim().min(1, "Choose a file").max(200),
  contentType: z.enum(EVIDENCE.types, `Use ${EVIDENCE.label}.`),
  sizeBytes: z.number().int().positive().max(EVIDENCE.maxBytes, `That file is too large. Use ${EVIDENCE.label}.`),
});

/** An answer to the reviewers' open questions: text, evidence files or both. */
export const answerSchema = z
  .object({
    body: z.string().trim().max(ANSWER_MAX, `Keep the answer under ${ANSWER_MAX.toLocaleString("en-GB")} characters`),
    fileIds: z.array(z.uuid()).max(MAX_ANSWER_FILES, `Attach up to ${MAX_ANSWER_FILES} files`),
  })
  .refine((a) => a.body.length > 0 || a.fileIds.length > 0, { message: "Write an answer or attach a file", path: ["body"] });

// ---------- re-review ----------

/** Company names as people type them: case and the spacing between words don't matter. */
function sameCompany(a: string, b: string): boolean {
  const normal = (name: string) => name.trim().replace(/\s+/g, " ").toLocaleLowerCase("en");
  return normal(a) === normal(b);
}

/**
 * Why a free re-review's inputs can't be taken, or null when they can. It reviews the same
 * company at the same stage as the first report (the stage also sets the price and the
 * delivery promise): only the material and figures change.
 */
export function rereviewMismatch(
  original: { companyName: string; stage: CompanyStage },
  inputs: { company: string; stage: InputStage },
): string | null {
  if (!sameCompany(original.companyName, inputs.company)) {
    return `A free re-review is of the company in the first report, ${original.companyName}. Order a new evaluation for another company.`;
  }
  if (inputs.stage !== inputStageFor(original.stage)) {
    return `A free re-review keeps the first report’s stage, ${COMPANY_STAGE_LABEL[original.stage]}. Order a new evaluation for another round.`;
  }
  return null;
}

// ---------- gates ----------

export type GateRow = GateState & { dueAt: Date | null; signedAt: Date | null };

export type FounderGate = {
  gate: GateId;
  name: string;
  roleLabel: string;
  /** Open is the gate being worked on now; sent back means it is being redone. */
  status: "signed" | "open" | "sent_back" | "waiting";
  /** Only for the open gate. */
  dueAt: Date | null;
  /** Whether a reviewer holds the open gate yet. */
  assigned: boolean;
};

/** The six gates in order, by role: before release the founder never sees reviewer names. */
export function founderGates(rows: readonly GateRow[]): FounderGate[] {
  const byGate = new Map(rows.map((r) => [r.gate, r]));
  const open = openGate(rows);
  return GATE_ORDER.map((gate) => {
    const row = byGate.get(gate);
    const isOpen = gate === open;
    return {
      gate,
      name: gateName(gate),
      roleLabel: STAFF_ROLE_LABEL[gateRole(gate)],
      status: row?.status === "signed" ? "signed" : isOpen ? (row?.status === "sent_back" ? "sent_back" : "open") : "waiting",
      dueAt: isOpen ? (row?.dueAt ?? null) : null,
      assigned: isOpen && Boolean(row?.assigneeId),
    };
  });
}

export type GateSignature = { gate: GateId; name: string; roleLabel: string; signerName: string; signedAt: Date };

/** The released report's review record: who signed each gate and when, and the partner's call. */
export type ReleasedReview = {
  releasedAt: Date;
  signatures: GateSignature[];
  /** G5: the partner's recommendation in their own words. */
  recommendation: string | null;
  verdict: Recommendation | null;
  verdictLabel: string | null;
};

export type SignedGateRow = { gate: GateId; signedAt: Date | null; signerName: string | null; recommendation: string | null; verdict: string | null };

/** Shown when a signer's account was deleted after signing. */
export const FORMER_REVIEWER = "Former RoundPath reviewer";

function isRecommendation(value: string | null): value is Recommendation {
  return value !== null && (RECOMMENDATIONS as readonly string[]).includes(value);
}

/** The review record from the signed gate rows, in gate order. Unsigned gates are left out. */
export function releasedReview(rows: readonly SignedGateRow[], releasedAt: Date): ReleasedReview {
  const byGate = new Map(rows.map((r) => [r.gate, r]));
  const signatures: GateSignature[] = [];
  for (const gate of GATE_ORDER) {
    const row = byGate.get(gate);
    if (!row?.signedAt) continue;
    signatures.push({
      gate,
      name: gateName(gate),
      roleLabel: STAFF_ROLE_LABEL[gateRole(gate)],
      signerName: row.signerName ?? FORMER_REVIEWER,
      signedAt: row.signedAt,
    });
  }
  const g5 = byGate.get("G5");
  const rawVerdict = g5?.verdict ?? null;
  const verdict = isRecommendation(rawVerdict) ? rawVerdict : null;
  return {
    releasedAt,
    signatures,
    recommendation: g5?.recommendation?.trim() || null,
    verdict,
    verdictLabel: verdict ? RECOMMENDATION_LABEL[verdict] : null,
  };
}

// ---------- order steps ----------

export type StepState = "done" | "current" | "paused" | "upcoming" | "failed";
export type OrderStep = { key: string; label: string; state: StepState; detail: string };

export type PremiumStepInput = {
  state: OrderState;
  paidAt: Date | null;
  priceCents: number;
  createdAt: Date;
  releasedAt: Date | null;
  withdrawnAt: Date | null;
  isRereview: boolean;
  draftedAt: Date | null;
  /** Questions reviewers asked, and how many still wait for an answer. */
  questions: { asked: number; open: number };
  /** The open gate while in review, for the step's detail. */
  openGate: FounderGate | null;
  /** The delivery promise with every pause added, while the order is under way. */
  promise: Date | null;
  activeShares: number;
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Ordered, AI draft, In review, Questions, Released, Shared: where a Premium order is. */
export function premiumSteps(o: PremiumStepInput): OrderStep[] {
  const released = o.state === "released" || o.state === "shared";
  const reviewing = o.state === "ai_draft" || o.state === "in_review" || o.state === "questions";
  const unpaid = awaitingPayment({ tier: "premium", state: o.state, paidAt: o.paidAt, priceCents: o.priceCents });

  const ordered: OrderStep = unpaid
    ? { key: "ordered", label: "Ordered", state: "current", detail: "Waiting for payment" }
    : {
        key: "ordered",
        label: "Ordered",
        state: "done",
        detail: o.paidAt ? `Paid ${dateTime(o.paidAt)}` : o.isRereview ? `Free re-review, ${dateTime(o.createdAt)}` : dateTime(o.createdAt),
      };

  const draft: OrderStep =
    o.state === "failed"
      ? { key: "draft", label: "AI draft", state: "failed", detail: "Failed" }
      : o.draftedAt
        ? { key: "draft", label: "AI draft", state: "done", detail: dateTime(o.draftedAt) }
        : {
            key: "draft",
            label: "AI draft",
            state: o.state === "ordered" && !unpaid ? "current" : "upcoming",
            detail: `Usually under ${AI_DRAFT_TARGET_MINUTES} minutes`,
          };

  const review: OrderStep = released
    ? { key: "review", label: "In review", state: "done", detail: "Six gates signed" }
    : o.state === "questions"
      ? { key: "review", label: "In review", state: "paused", detail: "Paused for your answer" }
      : reviewing && o.openGate
        ? {
            key: "review",
            label: "In review",
            state: "current",
            detail: `${o.openGate.gate} ${o.openGate.name} · ${o.openGate.roleLabel}`,
          }
        : { key: "review", label: "In review", state: "upcoming", detail: "Six signed gates" };

  const questions: OrderStep =
    o.questions.open > 0
      ? { key: "questions", label: "Questions", state: "current", detail: `${plural(o.questions.open, "question")} for you` }
      : o.questions.asked > 0
        ? { key: "questions", label: "Questions", state: "done", detail: `${plural(o.questions.asked, "question")} answered` }
        : { key: "questions", label: "Questions", state: "upcoming", detail: released ? "None asked" : "Only if a reviewer needs evidence" };

  const release: OrderStep = o.releasedAt
    ? { key: "released", label: "Released", state: "done", detail: dateTime(o.releasedAt) }
    : {
        key: "released",
        label: "Released",
        state: "upcoming",
        detail:
          o.state === "withdrawn"
            ? `Withdrawn ${dateTime(o.withdrawnAt)}`
            : o.promise
              ? `Due by ${dateTime(o.promise)}`
              : "Not yet",
      };

  const shared: OrderStep =
    o.state === "shared"
      ? {
          key: "shared",
          label: "Shared",
          state: "done",
          detail: o.activeShares > 0 ? `${plural(o.activeShares, "active link")}` : "Every link revoked",
        }
      : { key: "shared", label: "Shared", state: "upcoming", detail: released ? "Only with investors you choose" : "Not yet" };

  return [ordered, draft, review, questions, release, shared];
}

/**
 * The steps of a review an investor requested on an application: the Premium steps without
 * sharing, since the signed scorecard stays with the investor's team.
 */
export function applicationReviewSteps(o: Omit<PremiumStepInput, "activeShares" | "isRereview">): OrderStep[] {
  return premiumSteps({ ...o, isRereview: false, activeShares: 0 }).filter((step) => step.key !== "shared");
}
