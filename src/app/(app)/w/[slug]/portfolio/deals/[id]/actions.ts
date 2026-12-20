"use server";

import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb, type Tx } from "@/db";
import { dealDocuments, deals, diligenceItems, files, icMemos } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { integer } from "@/lib/format";
import { enqueueHubspotDealSync } from "@/lib/integrations/hubspot/jobs";
import { insertDefaultChecklist, isWorkspaceMember } from "@/lib/portfolio/deals";
import { dealDetailsSchema, dealFormInput, domainFromWebsite } from "@/lib/portfolio/deals-rules";
import {
  canUnsign,
  diligenceLabelSchema,
  diligenceNoteSchema,
  MAX_DILIGENCE_ITEMS,
  moveItem,
} from "@/lib/portfolio/diligence-rules";
import { IC_MEMO_MAX } from "@/lib/portfolio/ic-memo";
import { authorizeWorkspace, type WorkspaceContext } from "@/lib/session";
import { deleteObject } from "@/lib/storage";

const FEATURE = { feature: "portfolio" } as const;
const GONE = "This deal is no longer in your pipeline.";
const ITEM_GONE = "This checklist item was removed. Reload the page.";
const OWNER_NOT_MEMBER = "Pick an owner from your team.";

const uuid = z.uuid();

/** Saves a deal's company facts, owner, next step, pass reason and notes. */
export async function updateDealAction(slug: string, dealId: string, formData: FormData): Promise<ActionResult> {
  const parsed = dealDetailsSchema.safeParse(dealFormInput(formData));
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
  if (!uuid.safeParse(dealId).success) return fail(GONE);
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const { ownerId, website } = parsed.data;
    if (ownerId && !(await isWorkspaceMember(ctx.workspace.id, ownerId))) {
      return fail(OWNER_NOT_MEMBER, { ownerId: OWNER_NOT_MEMBER });
    }
    const updated = await getDb()
      .update(deals)
      .set({ ...parsed.data, domain: domainFromWebsite(website) })
      .where(and(eq(deals.id, dealId), eq(deals.workspaceId, ctx.workspace.id)))
      .returning({ id: deals.id });
    if (updated.length === 0) return fail(GONE);
    await enqueueHubspotDealSync(ctx.workspace.id, dealId);
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

/** Removes document rows and their stored files inside a transaction; storage goes last so a failure rolls back. */
async function deleteDocumentFiles(tx: Tx, workspaceId: string, fileIds: string[]): Promise<void> {
  if (fileIds.length === 0) return;
  const removed = await tx
    .delete(files)
    .where(and(eq(files.workspaceId, workspaceId), inArray(files.id, fileIds)))
    .returning({ storageKey: files.storageKey });
  for (const file of removed) await deleteObject(file.storageKey);
}

/**
 * Deletes a deal with its checklist, memo and documents (files included). Redirects to the
 * pipeline. The audit log keeps the deal's name and stage.
 */
export async function deleteDealAction(slug: string, dealId: string): Promise<ActionResult> {
  if (!uuid.safeParse(dealId).success) return fail(GONE);
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const workspaceId = ctx.workspace.id;
    const removed = await getDb().transaction(async (tx) => {
      const docs = await tx
        .select({ fileId: dealDocuments.fileId })
        .from(dealDocuments)
        .innerJoin(deals, and(eq(deals.id, dealDocuments.dealId), eq(deals.workspaceId, workspaceId)))
        .where(eq(dealDocuments.dealId, dealId));
      const [deal] = await tx
        .delete(deals)
        .where(and(eq(deals.id, dealId), eq(deals.workspaceId, workspaceId)))
        .returning({ id: deals.id, companyName: deals.companyName, stage: deals.stage });
      if (!deal) return false;
      await deleteDocumentFiles(
        tx,
        workspaceId,
        docs.map((d) => d.fileId),
      );
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "deal.delete",
          targetType: "deal",
          targetId: deal.id,
          meta: { companyName: deal.companyName, stage: deal.stage },
        },
        tx,
      );
      return true;
    });
    if (!removed) return fail(GONE);
    // The deal stays in HubSpot; the sync forgets its mapping.
    await enqueueHubspotDealSync(workspaceId, dealId);
  } catch (error) {
    return toActionError(error);
  }
  redirect(`/w/${slug}/portfolio/deals`);
}

/** Removes a document from the deal and deletes the stored file. */
export async function removeDealDocumentAction(slug: string, documentId: string): Promise<ActionResult> {
  const missing = "This document was already removed.";
  if (!uuid.safeParse(documentId).success) return fail(missing);
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const workspaceId = ctx.workspace.id;
    const removed = await getDb().transaction(async (tx) => {
      const [doc] = await tx
        .select({ id: dealDocuments.id, dealId: dealDocuments.dealId, fileId: dealDocuments.fileId, label: dealDocuments.label })
        .from(dealDocuments)
        .innerJoin(deals, and(eq(deals.id, dealDocuments.dealId), eq(deals.workspaceId, workspaceId)))
        .where(eq(dealDocuments.id, documentId))
        .limit(1);
      if (!doc) return false;
      await tx.delete(dealDocuments).where(eq(dealDocuments.id, doc.id));
      await deleteDocumentFiles(tx, workspaceId, [doc.fileId]);
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "deal_document.remove",
          targetType: "deal",
          targetId: doc.dealId,
          meta: { documentId: doc.id, label: doc.label },
        },
        tx,
      );
      return true;
    });
    if (!removed) return fail(missing);
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

// ---------- diligence checklist ----------

async function dealExists(workspaceId: string, dealId: string): Promise<boolean> {
  const [deal] = await getDb()
    .select({ id: deals.id })
    .from(deals)
    .where(and(eq(deals.id, dealId), eq(deals.workspaceId, workspaceId)))
    .limit(1);
  return deal !== undefined;
}

type ChecklistItem = { id: string; dealId: string; label: string; signedBy: string | null; signedAt: Date | null };

/** A checklist item on one of this workspace's deals. */
async function findItem(workspaceId: string, itemId: string): Promise<ChecklistItem | null> {
  const [item] = await getDb()
    .select({
      id: diligenceItems.id,
      dealId: diligenceItems.dealId,
      label: diligenceItems.label,
      signedBy: diligenceItems.signedBy,
      signedAt: diligenceItems.signedAt,
    })
    .from(diligenceItems)
    .innerJoin(deals, and(eq(deals.id, diligenceItems.dealId), eq(deals.workspaceId, workspaceId)))
    .where(eq(diligenceItems.id, itemId))
    .limit(1);
  return item ?? null;
}

async function authorizeItem(slug: string, itemId: string): Promise<{ ctx: WorkspaceContext; item: ChecklistItem } | null> {
  const ctx = await authorizeWorkspace(slug, FEATURE);
  const item = await findItem(ctx.workspace.id, itemId);
  return item ? { ctx, item } : null;
}

/** Adds the default checklist to a deal that has none (deals created outside the pipeline). */
export async function addDefaultChecklistAction(slug: string, dealId: string): Promise<ActionResult> {
  if (!uuid.safeParse(dealId).success) return fail(GONE);
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    if (!(await dealExists(ctx.workspace.id, dealId))) return fail(GONE);
    const added = await getDb().transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`diligence:${dealId}`}, 0))`);
      const [existing] = await tx.select({ id: diligenceItems.id }).from(diligenceItems).where(eq(diligenceItems.dealId, dealId)).limit(1);
      if (existing) return false;
      await insertDefaultChecklist(tx, dealId);
      return true;
    });
    if (!added) return fail("This deal already has a checklist. Reload the page.");
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

/** Adds an item to the end of a deal's checklist. */
export async function addDiligenceItemAction(slug: string, dealId: string, label: string): Promise<ActionResult> {
  const parsed = diligenceLabelSchema.safeParse(label);
  if (!parsed.success) return fail("Check the item name.", { label: parsed.error.issues[0]?.message ?? "Name the item" });
  if (!uuid.safeParse(dealId).success) return fail(GONE);
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    if (!(await dealExists(ctx.workspace.id, dealId))) return fail(GONE);
    const db = getDb();
    const [{ count, maxPosition } = { count: 0, maxPosition: 0 }] = await db
      .select({
        count: sql<number>`count(*)::int`,
        maxPosition: sql<number>`coalesce(max(${diligenceItems.position}), 0)::int`,
      })
      .from(diligenceItems)
      .where(eq(diligenceItems.dealId, dealId));
    if (count >= MAX_DILIGENCE_ITEMS) return fail(`A checklist can have up to ${MAX_DILIGENCE_ITEMS} items.`);
    await db.insert(diligenceItems).values({ dealId, label: parsed.data, position: maxPosition + 1 });
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

/** Renames an unsigned item; a signed item keeps the wording that was signed. */
export async function renameDiligenceItemAction(slug: string, itemId: string, label: string): Promise<ActionResult> {
  const parsed = diligenceLabelSchema.safeParse(label);
  if (!parsed.success) return fail("Check the item name.", { label: parsed.error.issues[0]?.message ?? "Name the item" });
  if (!uuid.safeParse(itemId).success) return fail(ITEM_GONE);
  try {
    const found = await authorizeItem(slug, itemId);
    if (!found) return fail(ITEM_GONE);
    const renamed = await getDb()
      .update(diligenceItems)
      .set({ label: parsed.data })
      .where(and(eq(diligenceItems.id, itemId), isNull(diligenceItems.signedAt)))
      .returning({ id: diligenceItems.id });
    if (renamed.length === 0) return fail("Unsign this item before renaming it.");
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

/** Saves the note on an item, signed or not. */
export async function saveDiligenceNoteAction(slug: string, itemId: string, note: string): Promise<ActionResult> {
  const parsed = diligenceNoteSchema.safeParse(note);
  if (!parsed.success) return fail("Check the note.", { note: parsed.error.issues[0]?.message ?? "Check the note" });
  if (!uuid.safeParse(itemId).success) return fail(ITEM_GONE);
  try {
    const found = await authorizeItem(slug, itemId);
    if (!found) return fail(ITEM_GONE);
    await getDb().update(diligenceItems).set({ note: parsed.data }).where(eq(diligenceItems.id, itemId));
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

/** Moves an item one place up or down the checklist. */
export async function moveDiligenceItemAction(slug: string, itemId: string, direction: "up" | "down"): Promise<ActionResult> {
  if (!uuid.safeParse(itemId).success || !z.enum(["up", "down"]).safeParse(direction).success) return fail(ITEM_GONE);
  try {
    const found = await authorizeItem(slug, itemId);
    if (!found) return fail(ITEM_GONE);
    await getDb().transaction(async (tx) => {
      const items = await tx
        .select({ id: diligenceItems.id })
        .from(diligenceItems)
        .where(eq(diligenceItems.dealId, found.item.dealId))
        .orderBy(asc(diligenceItems.position), asc(diligenceItems.createdAt))
        .for("update");
      const ordered = moveItem(items, itemId, direction);
      if (!ordered) return;
      await tx
        .update(diligenceItems)
        .set({
          position: sql`case ${sql.join(
            ordered.map((item, i) => sql`when ${diligenceItems.id} = ${item.id} then ${i + 1}::int`),
            sql` `,
          )} else ${diligenceItems.position} end`,
        })
        .where(eq(diligenceItems.dealId, found.item.dealId));
    });
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

/** Removes an unsigned item from the checklist. */
export async function removeDiligenceItemAction(slug: string, itemId: string): Promise<ActionResult> {
  if (!uuid.safeParse(itemId).success) return fail(ITEM_GONE);
  try {
    const found = await authorizeItem(slug, itemId);
    if (!found) return fail(ITEM_GONE);
    const removed = await getDb()
      .delete(diligenceItems)
      .where(and(eq(diligenceItems.id, itemId), isNull(diligenceItems.signedAt)))
      .returning({ id: diligenceItems.id });
    if (removed.length === 0) return fail("Unsign this item before removing it.");
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

/** Signs an item in the signed-in person's name. */
export async function signDiligenceItemAction(slug: string, itemId: string): Promise<ActionResult> {
  if (!uuid.safeParse(itemId).success) return fail(ITEM_GONE);
  try {
    const found = await authorizeItem(slug, itemId);
    if (!found) return fail(ITEM_GONE);
    const { ctx, item } = found;
    const signed = await getDb().transaction(async (tx) => {
      const [row] = await tx
        .update(diligenceItems)
        .set({ signedBy: ctx.user.id, signedAt: new Date() })
        .where(and(eq(diligenceItems.id, item.id), isNull(diligenceItems.signedAt)))
        .returning({ id: diligenceItems.id });
      if (!row) return false;
      await recordAudit(
        {
          workspaceId: ctx.workspace.id,
          actorType: "user",
          actorId: ctx.user.id,
          action: "diligence.sign",
          targetType: "deal",
          targetId: item.dealId,
          meta: { itemId: item.id, label: item.label },
        },
        tx,
      );
      return true;
    });
    if (!signed) return fail("Someone signed this item already. Reload the page.");
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

/** Takes a signature back. Only the signer or a workspace owner can. */
export async function unsignDiligenceItemAction(slug: string, itemId: string): Promise<ActionResult> {
  if (!uuid.safeParse(itemId).success) return fail(ITEM_GONE);
  try {
    const found = await authorizeItem(slug, itemId);
    if (!found) return fail(ITEM_GONE);
    const { ctx, item } = found;
    if (!canUnsign(item, ctx.user.id, ctx.role)) return fail("Only the person who signed, or an owner, can unsign this item.");
    await getDb().transaction(async (tx) => {
      await tx.update(diligenceItems).set({ signedBy: null, signedAt: null }).where(eq(diligenceItems.id, item.id));
      await recordAudit(
        {
          workspaceId: ctx.workspace.id,
          actorType: "user",
          actorId: ctx.user.id,
          action: "diligence.unsign",
          targetType: "deal",
          targetId: item.dealId,
          meta: { itemId: item.id, label: item.label, signedBy: item.signedBy, signedAt: item.signedAt?.toISOString() ?? null },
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

// ---------- IC memo ----------

const memoSchema = z.string().max(IC_MEMO_MAX, `Keep the memo under ${integer(IC_MEMO_MAX)} characters`);

/** Saves the deal's IC memo draft. */
export async function saveMemoAction(slug: string, dealId: string, body: string): Promise<ActionResult> {
  const parsed = memoSchema.safeParse(body);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the memo.");
  if (!uuid.safeParse(dealId).success) return fail(GONE);
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    if (!(await dealExists(ctx.workspace.id, dealId))) return fail(GONE);
    const values = { body: parsed.data, updatedBy: ctx.user.id, updatedAt: new Date() };
    await getDb()
      .insert(icMemos)
      .values({ dealId, ...values })
      .onConflictDoUpdate({ target: icMemos.dealId, set: values });
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
