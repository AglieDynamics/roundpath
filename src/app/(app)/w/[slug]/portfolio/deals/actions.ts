"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { dealDocuments, deals, files } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { beginUpload, finishUpload, UPLOAD_RULES } from "@/lib/files";
import { enqueueHubspotDealSync } from "@/lib/integrations/hubspot/jobs";
import { insertDeal, isWorkspaceMember, moveDeal } from "@/lib/portfolio/deals";
import {
  DEAL_DOCUMENT_LABEL_MAX,
  dealFormInput,
  domainFromWebsite,
  newDealSchema,
  passReasonSchema,
} from "@/lib/portfolio/deals-rules";
import { authorizeWorkspace } from "@/lib/session";
import { DEAL_STAGES } from "@/lib/taxonomy";
import { emitDealStageChanged } from "@/lib/webhooks/portfolio-events";

const FEATURE = { feature: "portfolio" } as const;
const GONE = "This deal is no longer in your pipeline. Reload the page.";
const NOT_INVESTOR = "Only investor workspaces have a deal pipeline.";
const OWNER_NOT_MEMBER = "Pick an owner from your team.";

/** Adds a deal by hand to the end of Inbound, with the default diligence checklist. */
export async function addDealAction(slug: string, formData: FormData): Promise<ActionResult<{ id: string }>> {
  const parsed = newDealSchema.safeParse(dealFormInput(formData));
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    if (ctx.workspace.kind !== "investor") return fail(NOT_INVESTOR);
    const { ownerId, website, ...rest } = parsed.data;
    if (ownerId && !(await isWorkspaceMember(ctx.workspace.id, ownerId))) {
      return fail(OWNER_NOT_MEMBER, { ownerId: OWNER_NOT_MEMBER });
    }
    const id = await getDb().transaction((tx) =>
      insertDeal(tx, ctx, { ...rest, website, domain: domainFromWebsite(website), ownerId }),
    );
    await emitDealStageChanged(ctx.workspace.id, id, null);
    await enqueueHubspotDealSync(ctx.workspace.id, id);
    refresh();
    return ok({ id });
  } catch (error) {
    return toActionError(error);
  }
}

const moveSchema = z.object({
  id: z.uuid(),
  stage: z.enum(DEAL_STAGES),
  /** Place among the other cards in the destination column; null appends. */
  index: z.int().min(0).max(10_000).nullable(),
  /** Required when the deal moves to Passed. */
  passReason: passReasonSchema.nullable(),
});

/** Moves a deal to a stage (and a place in that column); a move to Passed records why. */
export async function moveDealAction(slug: string, input: z.input<typeof moveSchema>): Promise<ActionResult> {
  const parsed = moveSchema.safeParse(input);
  if (!parsed.success) return fail("That move isn’t valid.", zodFieldErrors(parsed.error));
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const { id, stage, index, passReason } = parsed.data;
    const result = await moveDeal(ctx, { id, to: stage, index, passReason });
    if (result === "missing") return fail(GONE);
    if (result === "needs_reason") return fail("Add why you passed.", { passReason: "Add a short reason, e.g. Too early for us" });
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

const DOCUMENT_RULE = UPLOAD_RULES.deal_document;

const beginSchema = z.object({
  dealId: z.uuid(),
  filename: z.string().trim().min(1, "Choose a file").max(200),
  contentType: z.enum(DOCUMENT_RULE.types, `Use a ${DOCUMENT_RULE.label}.`),
  sizeBytes: z.number().int().positive().max(DOCUMENT_RULE.maxBytes, `Use a ${DOCUMENT_RULE.label}.`),
});

async function dealInWorkspace(workspaceId: string, dealId: string): Promise<{ id: string; companyName: string } | null> {
  const [deal] = await getDb()
    .select({ id: deals.id, companyName: deals.companyName })
    .from(deals)
    .where(and(eq(deals.id, dealId), eq(deals.workspaceId, workspaceId)))
    .limit(1);
  return deal ?? null;
}

/** Registers a pending deal document and returns the presigned URL the browser uploads to. */
export async function beginDealDocumentUploadAction(
  slug: string,
  input: z.input<typeof beginSchema>,
): Promise<ActionResult<{ fileId: string; uploadUrl: string }>> {
  const parsed = beginSchema.safeParse(input);
  if (!parsed.success) return fail("Choose a different file.", zodFieldErrors(parsed.error));
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const { dealId, ...file } = parsed.data;
    if (!(await dealInWorkspace(ctx.workspace.id, dealId))) return fail(GONE);
    const upload = await beginUpload({ workspaceId: ctx.workspace.id, userId: ctx.user.id, purpose: "deal_document", ...file });
    return ok(upload);
  } catch (error) {
    return toActionError(error);
  }
}

const finishSchema = z.object({
  dealId: z.uuid(),
  fileId: z.uuid(),
  label: z
    .string()
    .trim()
    .min(1, "Add a label")
    .max(DEAL_DOCUMENT_LABEL_MAX, `Keep it under ${DEAL_DOCUMENT_LABEL_MAX} characters`),
});

/** Verifies the uploaded document and attaches it to the deal. */
export async function finishDealDocumentUploadAction(slug: string, input: z.input<typeof finishSchema>): Promise<ActionResult> {
  const parsed = finishSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const workspaceId = ctx.workspace.id;
    const { dealId, fileId, label } = parsed.data;
    if (!(await dealInWorkspace(workspaceId, dealId))) return fail(GONE);

    const db = getDb();
    const [pending] = await db
      .select({ purpose: files.purpose, attachedTo: dealDocuments.id })
      .from(files)
      .leftJoin(dealDocuments, eq(dealDocuments.fileId, files.id))
      .where(and(eq(files.id, fileId), eq(files.workspaceId, workspaceId)))
      .limit(1);
    if (pending?.purpose !== "deal_document" || pending.attachedTo !== null) return fail("That upload was not found. Try again.");
    await finishUpload(workspaceId, fileId);

    await db.transaction(async (tx) => {
      const [doc] = await tx
        .insert(dealDocuments)
        .values({ dealId, fileId, label, createdBy: ctx.user.id })
        .returning({ id: dealDocuments.id });
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "deal_document.add",
          targetType: "deal",
          targetId: dealId,
          meta: { documentId: doc!.id, fileId, label },
        },
        tx,
      );
    });
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
