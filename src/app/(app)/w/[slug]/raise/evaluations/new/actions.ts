"use server";

import { and, eq, inArray, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { evaluationOrders, files, orderFiles } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { isTransientApiError } from "@/lib/evaluate/claude";
import { INPUT_STAGES } from "@/lib/evaluate/engine";
import { COMPANY_MAX, evaluationInputsSchema } from "@/lib/evaluate/inputs";
import { enqueueEvaluationDraft } from "@/lib/evaluate/draft-job";
import { ORDER_FILE_ROLES, PDF } from "@/lib/evaluate/material";
import type { ExtractedFigures } from "@/lib/evaluate/model-output";
import { includedProOrdersThisMonth } from "@/lib/evaluate/orders";
import { READ_BUSY, readFiguresForFounder, readerFailureReason } from "@/lib/evaluate/pipeline";
import { FOUNDER_TIERS, PRO_INCLUDED_PER_MONTH, type FounderTier } from "@/lib/evaluate/tiers";
import { beginUpload, finishUpload, UPLOAD_RULES } from "@/lib/files";
import { AuthorizationError, authorizeWorkspace, type WorkspaceContext } from "@/lib/session";

const RULE = UPLOAD_RULES.order_input;
/** Files one order can carry: the deck, the model and a handful of documents. */
const MAX_ORDER_FILES = 10;

/** Founder workspaces with write access order evaluations; Pro also needs the plan feature. */
async function authorizeOrdering(slug: string, tier: FounderTier = "snapshot"): Promise<WorkspaceContext> {
  const ctx = await authorizeWorkspace(slug, tier === "pro" ? { feature: "evaluate_pro_monthly" } : {});
  if (ctx.workspace.kind !== "founder") throw new AuthorizationError("Evaluations are ordered from a founder workspace.");
  if (ctx.access.mode === "read_only") {
    throw new AuthorizationError("This workspace is read-only after the plan ended. Choose a plan in Billing to order evaluations.");
  }
  return ctx;
}

// ---------- uploads ----------

const beginSchema = z.object({
  filename: z.string().trim().min(1, "Choose a file").max(200),
  contentType: z.enum(RULE.types, `Use ${RULE.label}.`),
  sizeBytes: z.number().int().positive().max(RULE.maxBytes, `That file is too large. Use ${RULE.label}.`),
});

/** Registers a pending material file and returns the presigned URL the browser uploads to. */
export async function beginMaterialUploadAction(
  slug: string,
  input: z.input<typeof beginSchema>,
): Promise<ActionResult<{ fileId: string; uploadUrl: string }>> {
  try {
    const ctx = await authorizeOrdering(slug);
    const parsed = beginSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Choose a different file.", zodFieldErrors(parsed.error));
    const upload = await beginUpload({ workspaceId: ctx.workspace.id, userId: ctx.user.id, purpose: "order_input", ...parsed.data });
    return ok(upload);
  } catch (error) {
    return toActionError(error);
  }
}

/** Verifies an uploaded material file (size and signature). */
export async function finishMaterialUploadAction(slug: string, fileId: string): Promise<ActionResult<{ fileId: string }>> {
  try {
    const ctx = await authorizeOrdering(slug);
    const id = z.uuid().safeParse(fileId);
    if (!id.success) return fail("That upload was not found. Try again.");
    const [pending] = await getDb()
      .select({ purpose: files.purpose })
      .from(files)
      .where(and(eq(files.id, id.data), eq(files.workspaceId, ctx.workspace.id)))
      .limit(1);
    if (pending?.purpose !== "order_input") return fail("That upload was not found. Try again.");
    const ready = await finishUpload(ctx.workspace.id, id.data);
    return ok({ fileId: ready.id });
  } catch (error) {
    return toActionError(error);
  }
}

// ---------- read my files ----------

const materialSchema = z
  .array(z.object({ fileId: z.uuid(), role: z.enum(ORDER_FILE_ROLES) }))
  .min(1, "Upload your deck first")
  .max(MAX_ORDER_FILES, `Attach up to ${MAX_ORDER_FILES} files`);

const readSchema = z.object({
  files: materialSchema,
  company: z.string().trim().min(1, "Add the company name").max(COMPANY_MAX),
  stage: z.enum(INPUT_STAGES),
});

export type ReadFiguresResult = {
  /** Null when nothing in the files could be cited. */
  figures: ExtractedFigures | null;
  /** Field path to "file, page N" for every figure filled. */
  sources: Record<string, string>;
  unread: { fileName: string; reason: string }[];
};

/**
 * "Read my files": Claude reads the uploaded files and copies the round figures, each with
 * the file and page it came from, for the founder to check. Nothing is saved but the audit.
 */
export async function readFiguresAction(slug: string, input: z.input<typeof readSchema>): Promise<ActionResult<ReadFiguresResult>> {
  try {
    const ctx = await authorizeOrdering(slug);
    const parsed = readSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check your files and try again.", zodFieldErrors(parsed.error));
    const { files: material, company, stage } = parsed.data;

    let result: Awaited<ReturnType<typeof readFiguresForFounder>>;
    try {
      result = await readFiguresForFounder(ctx.workspace.id, material, { company, stage });
    } catch (error) {
      const reason = readerFailureReason(error) ?? (isTransientApiError(error) ? READ_BUSY : null);
      if (reason === null) throw error;
      return fail(`${reason} You can still enter the figures by hand.`);
    }

    await recordAudit({
      workspaceId: ctx.workspace.id,
      actorType: "user",
      actorId: ctx.user.id,
      action: "evaluation.read_figures",
      meta: { files: material.length, figuresFound: Object.keys(result.sources).length, unreadFiles: result.unread.length, ...result.usage },
    });
    return ok({
      figures: result.figures,
      sources: result.sources,
      unread: result.unread.map((f) => ({ fileName: f.fileName, reason: f.reason })),
    });
  } catch (error) {
    return toActionError(error);
  }
}

// ---------- order ----------

const orderSchema = z.object({
  tier: z.enum(FOUNDER_TIERS),
  inputs: evaluationInputsSchema,
  files: materialSchema.refine((list) => list.some((f) => f.role === "deck"), "Add your deck as a PDF"),
});

/** Field errors keyed as the form names them ("plan.revenue.0", not "inputs.plan.revenue.0"). */
function formFieldErrors(error: z.ZodError): Record<string, string> {
  return Object.fromEntries(Object.entries(zodFieldErrors(error)).map(([key, message]) => [key.replace(/^inputs\./, ""), message]));
}

/**
 * Orders a Snapshot or Pro evaluation: checks the files, takes this month's Pro allowance
 * when it is Pro, creates the order with its files and queues the AI draft.
 */
export async function createEvaluationOrderAction(
  slug: string,
  input: z.input<typeof orderSchema>,
): Promise<ActionResult<{ orderId: string }>> {
  try {
    const tier = z.enum(FOUNDER_TIERS).safeParse(input.tier);
    if (!tier.success) return fail("Choose Snapshot or Pro.");
    const ctx = await authorizeOrdering(slug, tier.data);
    const parsed = orderSchema.safeParse(input);
    if (!parsed.success) return fail("Check the highlighted fields.", formFieldErrors(parsed.error));
    const { inputs, files: material } = parsed.data;
    const workspaceId = ctx.workspace.id;
    const db = getDb();

    const fileIds = [...new Set(material.map((m) => m.fileId))];
    const rows = await db
      .select({ id: files.id, contentType: files.contentType })
      .from(files)
      .where(and(inArray(files.id, fileIds), eq(files.workspaceId, workspaceId), eq(files.purpose, "order_input"), eq(files.status, "ready")));
    if (rows.length !== fileIds.length) return fail("Some uploads didn’t finish. Remove them and upload again.", { files: "Upload again" });
    const types = new Map(rows.map((r) => [r.id, r.contentType]));
    if (material.some((m) => m.role === "deck" && types.get(m.fileId) !== PDF)) {
      return fail("Upload the deck as a PDF.", { files: "Upload the deck as a PDF" });
    }

    const created = await db.transaction(async (tx) => {
      if (tier.data === "pro") {
        // One Pro order at a time per workspace, so two tabs can't both take the allowance.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`evaluations:pro:${workspaceId}`}, 0))`);
        if ((await includedProOrdersThisMonth(workspaceId, new Date(), tx)) >= PRO_INCLUDED_PER_MONTH) return null;
      }
      const [order] = await tx
        .insert(evaluationOrders)
        .values({
          workspaceId,
          orderedBy: ctx.user.id,
          source: "founder",
          tier: tier.data,
          companyName: inputs.company,
          stage: inputs.stage,
          inputs,
          priceCents: 0,
          includedInPlan: tier.data === "pro",
        })
        .returning({ id: evaluationOrders.id });
      await tx.insert(orderFiles).values(
        [...new Map(material.map((m) => [m.fileId, m])).values()].map((m) => ({ orderId: order!.id, fileId: m.fileId, role: m.role })),
      );
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "evaluation_order.create",
          targetType: "evaluation_order",
          targetId: order!.id,
          meta: { tier: tier.data, files: fileIds.length, includedInPlan: tier.data === "pro" },
        },
        tx,
      );
      return order!;
    });
    if (!created) return fail("This month’s Pro evaluation is already used. Order a Snapshot, or wait for next month.");

    await enqueueEvaluationDraft(created.id);
    refresh();
    return ok({ orderId: created.id });
  } catch (error) {
    return toActionError(error);
  }
}
