import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { evaluationOrders, evaluations, files, user, workspaces } from "@/db/schema";
import type { CitedClaim, EvaluationInputs } from "@/db/schema/evaluation";
import { recordAudit } from "@/lib/audit";
import { env } from "@/lib/env";
import { absoluteUrl } from "@/lib/http";
import { enqueueJob } from "@/lib/jobs/queue";
import { readObject } from "@/lib/storage";
import { citationLabel, unreadFileClaims, type RegisterClaim, type UnreadFile } from "./claims";
import {
  extractFigures,
  isConfigurationError,
  isMaterialRejected,
  prepareDocuments,
  readClaims,
  ReaderDeclined,
  ReaderOutputInvalid,
  scoreRound,
  type MaterialFile,
} from "./claude";
import { draftFailedNotice, type OrderNotice } from "./draft-notice";
import { computeFinancials, DEFAULT_FUND_LENS, evaluateRound, reconcileRuns, RECOMMENDATION_LABEL, type InputStage } from "./engine";
import { extractOfficeFile } from "./extract";
import { blankInputs, COMPANY_MAX, evaluationInputsSchema, inputStageFor, withExtractedFigures } from "./inputs";
import { byRole, readability } from "./material";
import { composeMemo, memoText } from "./memo";
import type { ExtractedFigures, FigureSources } from "./model-output";
import { latestEvaluation, orderMaterial, type OrderMaterial, type OrderRow } from "./orders";
import { orderPagePath } from "./premium";
import { TIER_LABEL } from "./tiers";
import { servedModels, summariseUsage, type CallUsage } from "./usage";
import { SCORECARD_VERSION, type StoredScorecard } from "./view";

/** Why a draft failed, in words the founder sees on the order. */
export const DRAFT_FAILURE = {
  nothingReadable:
    "None of the files could be read. Upload the deck as a PDF and the model as Excel, CSV or PDF, without a password, then start a new evaluation.",
  noClaims: "We couldn’t find statements to cite in the material. Check that the files have readable text, not only images, then try again.",
  declined: "The AI reader declined to assess this material. Contact support if you think this is a mistake.",
  unusable: "We couldn’t produce a reliable draft from this material. Try again, or contact support if it keeps happening.",
  rejected:
    "One of the files couldn’t be processed: it may be damaged, password-protected, over 600 pages or too large in total. Start a new evaluation with a fresh copy.",
  unavailable: "The AI reader isn’t available right now. We’ve logged the problem. Try again later.",
  retriesExhausted: "The AI reader stayed unavailable for too long. Try again in a few minutes.",
  badFigures: "The round figures on this order couldn’t be read. Start a new evaluation.",
} as const;

/**
 * The order was marked failed with a reason the founder can read. Retrying the job would
 * fail the same way, so job handlers stop on it.
 */
export class EvaluationDraftFailed extends Error {
  constructor(
    readonly orderId: string,
    readonly reason: string,
  ) {
    super(reason);
    this.name = "EvaluationDraftFailed";
  }
}

/**
 * The order doesn't wait for a draft: it was withdrawn, or it is a Premium order whose
 * material isn't complete (not paid yet). Job handlers stop on it without retrying.
 */
export class DraftNotNeeded extends Error {
  constructor(
    readonly orderId: string,
    reason: string,
  ) {
    super(`Evaluation order ${orderId} needs no draft: ${reason}`);
    this.name = "DraftNotNeeded";
  }
}

/** Shown when "Read my files" meets a busy or briefly unreachable API. */
export const READ_BUSY = "The AI reader is busy right now. Try again in a minute, or enter the figures by hand.";

/** The founder-safe reason for a reader failure, or null when the error is transient and should be retried. */
export function readerFailureReason(error: unknown): string | null {
  if (error instanceof ReaderDeclined) return DRAFT_FAILURE.declined;
  if (error instanceof ReaderOutputInvalid) return DRAFT_FAILURE.unusable;
  if (isMaterialRejected(error)) return DRAFT_FAILURE.rejected;
  if (isConfigurationError(error)) return DRAFT_FAILURE.unavailable;
  return null;
}

/**
 * Reads the readable files from storage; the rest are listed as unread with the reason. Excel
 * and Word files are turned into text in a worker thread (see ./extract); one that fails is
 * listed as unread, and the parts of one that the reader's limits leave out are listed too.
 */
async function loadMaterialFiles(rows: readonly OrderMaterial[]): Promise<{ readable: MaterialFile[]; unread: UnreadFile[] }> {
  const readable: MaterialFile[] = [];
  const unread: UnreadFile[] = [];
  for (const row of byRole(rows)) {
    const file = { fileId: row.fileId, fileName: row.fileName };
    const check = readability(row);
    if (!check.readable) {
      unread.push({ ...file, reason: check.reason });
      continue;
    }
    const bytes = await readObject(row.storageKey);
    if (check.kind === "pdf") {
      readable.push({ ...file, kind: "pdf", bytes });
      continue;
    }
    if (check.kind === "text") {
      readable.push({ ...file, kind: "text", text: bytes.toString("utf8").replace(/^﻿/, "") });
      continue;
    }
    const extraction = await extractOfficeFile(check.kind, bytes);
    if (!extraction.readable) {
      // The founder sees the reason; the parser's own error is for the operator.
      if (extraction.cause !== undefined) console.error(`Could not parse evaluation file ${row.fileId}`, extraction.cause);
      unread.push({ ...file, reason: extraction.reason });
      continue;
    }
    readable.push({ ...file, kind: "blocks", blocks: extraction.blocks, context: extraction.context });
    unread.push(...extraction.omitted.map((part) => ({ ...file, reason: part })));
  }
  return { readable, unread };
}

type ReadMaterial = { claims: RegisterClaim[]; unread: UnreadFile[]; readableCount: number; release: () => Promise<void> };

/** Reads the material into a cited claims register. The caller must call `release` afterwards. */
async function readMaterial(
  rows: readonly OrderMaterial[],
  context: { company: string; stage: InputStage },
  usage: CallUsage[],
): Promise<ReadMaterial> {
  const { readable, unread } = await loadMaterialFiles(rows);
  if (readable.length === 0) return { claims: [], unread, readableCount: 0, release: async () => {} };
  const { documents, release } = await prepareDocuments(readable);
  try {
    const claims = await readClaims(documents, context, usage);
    return { claims, unread, readableCount: readable.length, release };
  } catch (error) {
    await release();
    throw error;
  }
}

type LoadedOrder = OrderRow & { workspaceSlug: string };

async function loadOrder(orderId: string): Promise<LoadedOrder | null> {
  const [row] = await getDb()
    .select({ order: evaluationOrders, workspaceSlug: workspaces.slug })
    .from(evaluationOrders)
    .innerJoin(workspaces, eq(workspaces.id, evaluationOrders.workspaceId))
    .where(eq(evaluationOrders.id, orderId))
    .limit(1);
  return row ? { ...row.order, workspaceSlug: row.workspaceSlug } : null;
}

/** The page where the orderer follows the order: an investor's application page for the reviews they requested. */
function orderUrl(order: LoadedOrder): string {
  return absoluteUrl(orderPagePath(order.workspaceSlug, order), env.APP_URL);
}

/** Emails the person who ordered the evaluation, when there is one, with a link to the order. */
async function notifyOrderer(order: LoadedOrder, notice: OrderNotice, dedupeKey: string): Promise<void> {
  if (!order.orderedBy) return;
  const [orderer] = await getDb().select({ email: user.email }).from(user).where(eq(user.id, order.orderedBy)).limit(1);
  if (!orderer) return;
  await enqueueJob("email.send", { to: orderer.email, subject: notice.subject, text: [...notice.lines, "", orderUrl(order)].join("\n") }, { dedupeKey });
}

/** Marks a still-ordered order failed, audits it and tells the orderer. Does nothing if it moved on. */
async function markFailed(order: LoadedOrder, reason: string, usage: readonly CallUsage[], cause: string): Promise<void> {
  const failed = await getDb().transaction(async (tx) => {
    const [updated] = await tx
      .update(evaluationOrders)
      .set({ state: "failed", failureReason: reason })
      .where(and(eq(evaluationOrders.id, order.id), eq(evaluationOrders.state, "ordered")))
      .returning({ id: evaluationOrders.id });
    if (!updated) return false;
    await recordAudit(
      {
        workspaceId: order.workspaceId,
        actorType: "ai",
        action: "evaluation.draft_failed",
        targetType: "evaluation_order",
        targetId: order.id,
        meta: { cause, ...summariseUsage(usage) },
      },
      tx,
    );
    return true;
  });
  if (!failed) return;
  await notifyOrderer(order, draftFailedNotice(order, reason), `evaluation.failed:${order.id}:${order.updatedAt.getTime()}`);
}

/** Marks an order failed after the job ran out of retries on transient errors. */
export async function failDraftAfterRetries(orderId: string): Promise<void> {
  const order = await loadOrder(orderId);
  if (order?.state === "ordered") await markFailed(order, DRAFT_FAILURE.retriesExhausted, [], "retries_exhausted");
}

async function existingDraft(orderId: string, state: string): Promise<{ evaluationId: string }> {
  const existing = await latestEvaluation(orderId);
  if (existing) return { evaluationId: existing.id };
  if (state === "withdrawn") throw new DraftNotNeeded(orderId, "it was withdrawn");
  throw new Error(`Evaluation order ${orderId} is ${state} and has no draft; only orders waiting for a draft can be drafted`);
}

/** Investor-side orders carry no founder figures: Claude copies them from the register instead. */
async function inputsFromMaterial(
  order: LoadedOrder,
  stage: InputStage,
  claims: readonly CitedClaim[],
  usage: CallUsage[],
): Promise<{ inputs: EvaluationInputs; figureSources: FigureSources }> {
  const { figures, sources } = await extractFigures({ company: order.companyName, stage }, claims, usage);
  const base = blankInputs({ company: order.companyName.slice(0, COMPANY_MAX), stage, currency: figures.currency ?? "EUR", roundSize: null });
  return { inputs: withExtractedFigures(base, figures), figureSources: sources };
}

/**
 * Drafts the evaluation for one order: reads the material with citations, takes the founder's
 * figures (or copies them from the material for investor-side orders), scores the round
 * (twice for Pro and Premium, the consistency run), runs the engine, writes the next
 * evaluation version and moves the order on: Snapshot and Pro to released, Premium to
 * ai_draft for human review.
 *
 * A refusal, unreadable material or an unusable answer marks the order failed with a reason
 * the founder can read and throws EvaluationDraftFailed. Transient API and storage errors are
 * thrown as they are, so the job retries. Calling it again for an order that already has a
 * draft returns that draft.
 */
export async function draftEvaluation(orderId: string): Promise<{ evaluationId: string }> {
  const order = await loadOrder(orderId);
  if (!order) throw new Error(`Evaluation order ${orderId} does not exist`);
  // A failed order is retried by moving it back to ordered first; drafting it as it is would fail again.
  if (order.state === "failed") throw new EvaluationDraftFailed(order.id, order.failureReason ?? DRAFT_FAILURE.unusable);
  if (order.state !== "ordered") return existingDraft(orderId, order.state);
  // Premium material is complete once the order is paid (or a free re-review is submitted).
  if (order.tier === "premium" && !order.materialCompleteAt) throw new DraftNotNeeded(order.id, "the Premium order isn't paid yet");

  const usage: CallUsage[] = [];
  const stage = inputStageFor(order.stage);
  const fail = async (reason: string, cause: string): Promise<never> => {
    await markFailed(order, reason, usage, cause);
    throw new EvaluationDraftFailed(order.id, reason);
  };
  let release = async () => {};
  try {
    const founderInputs = order.inputs === null ? null : evaluationInputsSchema.safeParse(order.inputs);
    if (founderInputs && !founderInputs.success) return await fail(DRAFT_FAILURE.badFigures, "invalid_inputs");

    const material = await readMaterial(await orderMaterial(order.id, order.workspaceId), { company: order.companyName, stage }, usage);
    release = material.release;
    if (material.readableCount === 0) return await fail(DRAFT_FAILURE.nothingReadable, "no_readable_files");
    const { claims, unread } = material;
    if (claims.length === 0) return await fail(DRAFT_FAILURE.noClaims, "no_claims");

    // Figures read from the material pass the same checks as the founder form, so the stored
    // scorecard always reads back.
    const resolved = founderInputs
      ? { checked: founderInputs, figureSources: {}, inputsOrigin: "founder" as const }
      : await inputsFromMaterial(order, stage, claims, usage).then((m) => ({
          checked: evaluationInputsSchema.safeParse(m.inputs),
          figureSources: m.figureSources,
          inputsOrigin: "material" as const,
        }));
    if (!resolved.checked.success) return await fail(DRAFT_FAILURE.unusable, "invalid_extracted_inputs");
    const inputs = resolved.checked.data;
    const { figureSources, inputsOrigin } = resolved;

    const fundLens = DEFAULT_FUND_LENS;
    const brief = { inputs, financials: computeFinancials(inputs, fundLens), claims, unread };
    // Pro and Premium score twice and compare (the consistency run); the runs are independent.
    const [scored, rerun] = await Promise.all([scoreRound(brief, usage), order.tier === "snapshot" ? null : scoreRound(brief, usage)]);
    const { judgement, unstable } = rerun
      ? reconcileRuns(scored.judgement, rerun.judgement, inputs.stage, inputs.overlays)
      : { judgement: scored.judgement, unstable: [] };
    const result = evaluateRound(inputs, judgement, fundLens);
    const register = [...claims, ...unreadFileClaims(unread)];
    const memo = composeMemo({
      tier: order.tier,
      company: inputs.company,
      currency: inputs.currency,
      result,
      claims: register,
      redFlags: scored.redFlags,
      claimsToVerify: scored.claimsToVerify,
      questions: scored.questions,
      unstable,
      inputsOrigin,
      overridesApplied: 0,
    });
    const scorecard: StoredScorecard = {
      version: SCORECARD_VERSION,
      tier: order.tier,
      inputs,
      inputsOrigin,
      figureSources,
      fundLens,
      judgement,
      unstableDimensions: unstable,
      claimsToVerify: scored.claimsToVerify,
      result,
    };
    const model = servedModels(usage, env.ANTHROPIC_MODEL);
    const releaseNow = order.tier !== "premium";

    const saved = await getDb().transaction(async (tx) => {
      const [current] = await tx
        .select({ state: evaluationOrders.state })
        .from(evaluationOrders)
        .where(eq(evaluationOrders.id, order.id))
        .for("update");
      if (current?.state !== "ordered") return null;
      const [{ next } = { next: 1 }] = await tx
        .select({ next: sql<number>`coalesce(max(${evaluations.version}), 0)::int + 1` })
        .from(evaluations)
        .where(eq(evaluations.orderId, order.id));
      const [row] = await tx
        .insert(evaluations)
        .values({
          orderId: order.id,
          version: next,
          scorecard,
          claims: register,
          redFlags: scored.redFlags,
          questions: scored.questions,
          valuation: result.valuation,
          memo: memoText(memo),
          model,
          usage: summariseUsage(usage),
        })
        .returning({ id: evaluations.id, version: evaluations.version });
      await tx
        .update(evaluationOrders)
        .set(releaseNow ? { state: "released", releasedAt: new Date(), failureReason: null } : { state: "ai_draft", failureReason: null })
        .where(eq(evaluationOrders.id, order.id));
      await recordAudit(
        {
          workspaceId: order.workspaceId,
          actorType: "ai",
          action: "evaluation.draft",
          targetType: "evaluation_order",
          targetId: order.id,
          meta: {
            evaluationId: row!.id,
            version: row!.version,
            tier: order.tier,
            grade: result.aggregate.grade,
            claims: claims.length,
            unreadFiles: unread.length,
            inputsOrigin,
            model,
            ...summariseUsage(usage),
          },
        },
        tx,
      );
      return row!;
    });

    // Another run finished this order first (keep its draft), or it was withdrawn meanwhile.
    if (!saved) return existingDraft(order.id, (await loadOrder(order.id))?.state ?? "deleted");
    if (releaseNow) {
      await notifyOrderer(
        order,
        {
          subject: `Your ${TIER_LABEL[order.tier]} evaluation of ${order.companyName} is ready`,
          lines: [`Grade ${result.aggregate.grade}, ${RECOMMENDATION_LABEL[result.aggregate.recommendation].toLowerCase()}.`, "", "Open the scorecard:"],
        },
        `evaluation.ready:${saved.id}`,
      );
    }
    return { evaluationId: saved.id };
  } catch (error) {
    if (error instanceof EvaluationDraftFailed || error instanceof DraftNotNeeded) throw error;
    const reason = readerFailureReason(error);
    if (reason === null) throw error;
    console.error(`Evaluation draft for order ${order.id} failed`, error);
    return await fail(reason, error instanceof Error ? error.name : "unknown");
  } finally {
    await release();
  }
}

/** A file for "Read my files": the founder's upload and the role they gave it. */
export type FounderMaterial = { fileId: string; role: string };

/**
 * "Read my files" on the new-evaluation form: reads the founder's uploads and copies the
 * round figures from them, each with the file and page it came from, for the founder to
 * check before ordering. Throws reader errors for the caller to explain (see
 * readerFailureReason); returns no figures when nothing could be cited.
 */
export async function readFiguresForFounder(
  workspaceId: string,
  material: readonly FounderMaterial[],
  context: { company: string; stage: InputStage },
): Promise<{ figures: ExtractedFigures | null; sources: Record<string, string>; unread: UnreadFile[]; usage: Record<string, number> }> {
  const roles = new Map(material.map((m) => [m.fileId, m.role]));
  const rows = await getDb()
    .select({
      fileId: files.id,
      fileName: files.filename,
      contentType: files.contentType,
      sizeBytes: files.sizeBytes,
      status: files.status,
      storageKey: files.storageKey,
    })
    .from(files)
    .where(and(eq(files.workspaceId, workspaceId), eq(files.purpose, "order_input"), inArray(files.id, [...roles.keys()])));

  const usage: CallUsage[] = [];
  const read = await readMaterial(
    rows.map((r) => ({ ...r, role: roles.get(r.fileId) ?? "document" })),
    context,
    usage,
  );
  try {
    if (read.claims.length === 0) return { figures: null, sources: {}, unread: read.unread, usage: summariseUsage(usage) };
    const { figures, sources } = await extractFigures(context, read.claims, usage);
    const byId = new Map(read.claims.map((c) => [c.id, c]));
    const labels: Record<string, string> = {};
    for (const [path, claimId] of Object.entries(sources)) {
      const claim = byId.get(claimId);
      if (claim) labels[path] = citationLabel(claim);
    }
    return { figures, sources: labels, unread: read.unread, usage: summariseUsage(usage) };
  } finally {
    await read.release();
  }
}
