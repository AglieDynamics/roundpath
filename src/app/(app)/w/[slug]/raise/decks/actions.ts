"use server";

import { and, eq, isNull, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { deckLinks, decks, files, raiseInvestors } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { hashPassword, randomToken } from "@/lib/crypto";
import { beginUpload, finishUpload, UPLOAD_RULES } from "@/lib/files";
import { deckLinkUrl } from "@/lib/raise/decks";
import {
  DECK_LABEL_MAX,
  LINK_PASSWORD_MAX,
  LINK_PASSWORD_MIN,
  RECIPIENT_LABEL_MAX,
} from "@/lib/raise/decks-rules";
import { MAX_DECK_PAGES } from "@/lib/raise/links-rules";
import { authorizeWorkspace } from "@/lib/session";

const FEATURE = { feature: "raise_crm" } as const;

// ---------- deck versions ----------

const beginSchema = z.object({
  filename: z.string().trim().min(1, "Choose a PDF").max(200),
  contentType: z.literal("application/pdf", `Use a ${UPLOAD_RULES.deck.label}.`),
  sizeBytes: z.number().int().positive().max(UPLOAD_RULES.deck.maxBytes, `Use a ${UPLOAD_RULES.deck.label}.`),
});

/** Registers a pending deck file and returns the presigned URL the browser uploads to. */
export async function beginDeckUploadAction(
  slug: string,
  input: z.input<typeof beginSchema>,
): Promise<ActionResult<{ fileId: string; uploadUrl: string }>> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = beginSchema.safeParse(input);
    if (!parsed.success) return fail("Choose a different file.", zodFieldErrors(parsed.error));
    const upload = await beginUpload({ workspaceId: ctx.workspace.id, userId: ctx.user.id, purpose: "deck", ...parsed.data });
    return ok(upload);
  } catch (error) {
    return toActionError(error);
  }
}

const finishSchema = z.object({
  fileId: z.uuid(),
  label: z.string().trim().min(1, "Add a label").max(DECK_LABEL_MAX, `Keep it under ${DECK_LABEL_MAX} characters`),
  pageCount: z.number().int().min(1).max(MAX_DECK_PAGES, `Decks can have up to ${MAX_DECK_PAGES} pages`),
});

/** Verifies the uploaded PDF and adds it as the next deck version. */
export async function finishDeckUploadAction(
  slug: string,
  input: z.input<typeof finishSchema>,
): Promise<ActionResult<{ deckId: string; version: number }>> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = finishSchema.safeParse(input);
    if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
    const { fileId, label, pageCount } = parsed.data;
    const workspaceId = ctx.workspace.id;

    const [pending] = await getDb()
      .select({ purpose: files.purpose })
      .from(files)
      .where(and(eq(files.id, fileId), eq(files.workspaceId, workspaceId)))
      .limit(1);
    if (pending?.purpose !== "deck") return fail("That upload was not found. Try again.");
    await finishUpload(workspaceId, fileId);

    const deck = await getDb().transaction(async (tx) => {
      // One version number per upload, even when two uploads finish at once.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`decks:${workspaceId}`}, 0))`);
      const [existing] = await tx
        .select({ id: decks.id, version: decks.version })
        .from(decks)
        .where(and(eq(decks.workspaceId, workspaceId), eq(decks.fileId, fileId)))
        .limit(1);
      if (existing) return existing;

      await tx.update(files).set({ pageCount }).where(and(eq(files.id, fileId), eq(files.workspaceId, workspaceId)));
      const [{ next } = { next: 1 }] = await tx
        .select({ next: sql<number>`coalesce(max(${decks.version}), 0)::int + 1` })
        .from(decks)
        .where(eq(decks.workspaceId, workspaceId));
      const [created] = await tx
        .insert(decks)
        .values({ workspaceId, label, version: next, fileId, createdBy: ctx.user.id })
        .returning({ id: decks.id, version: decks.version });
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "deck.upload",
          targetType: "deck",
          targetId: created!.id,
          meta: { version: created!.version, fileId, pageCount },
        },
        tx,
      );
      return created!;
    });

    refresh();
    return ok({ deckId: deck.id, version: deck.version });
  } catch (error) {
    return toActionError(error);
  }
}

// ---------- tracked links ----------

const linkPasswordSchema = z
  .string()
  .min(LINK_PASSWORD_MIN, `Use at least ${LINK_PASSWORD_MIN} characters`)
  .max(LINK_PASSWORD_MAX, `Use at most ${LINK_PASSWORD_MAX} characters`);

/** Blank means no password. */
const optionalPassword = z
  .string()
  .transform((v) => (v === "" ? null : v))
  .pipe(linkPasswordSchema.nullable());

const futureMoment = z.iso
  .datetime({ offset: true, error: "Pick a date" })
  .transform((v) => new Date(v))
  .refine((d) => d.getTime() > Date.now(), "Pick a date from today on")
  .nullable();

const recipientLabel = z
  .string()
  .trim()
  .min(1, "Add who this link is for")
  .max(RECIPIENT_LABEL_MAX, `Keep it under ${RECIPIENT_LABEL_MAX} characters`);

const createLinkSchema = z.object({
  deckId: z.uuid("Pick a deck version"),
  recipient: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("investor"), raiseInvestorId: z.uuid("Pick an investor") }),
    z.object({ kind: z.literal("label"), label: recipientLabel }),
  ]),
  requireEmail: z.boolean(),
  allowDownload: z.boolean(),
  password: optionalPassword,
  expiresAt: futureMoment,
});

/** Creates a tracked link for one recipient. Returns the URL to send. */
export async function createDeckLinkAction(
  slug: string,
  input: z.input<typeof createLinkSchema>,
): Promise<ActionResult<{ linkId: string; url: string }>> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = createLinkSchema.safeParse(input);
    if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
    const { deckId, recipient, requireEmail, allowDownload, password: linkPassword, expiresAt } = parsed.data;
    const workspaceId = ctx.workspace.id;
    const db = getDb();

    const [deck] = await db
      .select({ id: decks.id })
      .from(decks)
      .where(and(eq(decks.id, deckId), eq(decks.workspaceId, workspaceId)))
      .limit(1);
    if (!deck) return fail("That deck version was not found.", { deckId: "Pick a deck version" });

    let label: string;
    let raiseInvestorId: string | null = null;
    if (recipient.kind === "investor") {
      const [investor] = await db
        .select({ id: raiseInvestors.id, name: raiseInvestors.name })
        .from(raiseInvestors)
        .where(and(eq(raiseInvestors.id, recipient.raiseInvestorId), eq(raiseInvestors.workspaceId, workspaceId)))
        .limit(1);
      if (!investor) return fail("That investor is no longer on your board.", { "recipient.raiseInvestorId": "Pick an investor" });
      label = investor.name.slice(0, RECIPIENT_LABEL_MAX);
      raiseInvestorId = investor.id;
    } else {
      label = recipient.label;
    }

    const linkSlug = randomToken(16);
    const link = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(deckLinks)
        .values({
          workspaceId,
          deckId,
          raiseInvestorId,
          recipientLabel: label,
          slug: linkSlug,
          passwordHash: linkPassword ? await hashPassword(linkPassword) : null,
          requireEmail,
          allowDownload,
          expiresAt,
          createdBy: ctx.user.id,
        })
        .returning({ id: deckLinks.id });
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "deck_link.create",
          targetType: "deck_link",
          targetId: created!.id,
          meta: { deckId, raiseInvestorId, requireEmail, allowDownload, password: linkPassword != null, expiresAt },
        },
        tx,
      );
      return created!;
    });

    refresh();
    return ok({ linkId: link.id, url: deckLinkUrl(linkSlug) });
  } catch (error) {
    return toActionError(error);
  }
}

const updateLinkSchema = z.object({
  linkId: z.uuid(),
  recipientLabel,
  requireEmail: z.boolean(),
  allowDownload: z.boolean(),
  password: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("keep") }),
    z.object({ mode: z.literal("remove") }),
    z.object({ mode: z.literal("set"), value: linkPasswordSchema }),
  ]),
  expiresAt: futureMoment,
});

/** Changes a live link's recipient label and options. Revoked links stay as they are. */
export async function updateDeckLinkAction(slug: string, input: z.input<typeof updateLinkSchema>): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = updateLinkSchema.safeParse(input);
    if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
    const { linkId, password: passwordChange, ...changes } = parsed.data;
    const workspaceId = ctx.workspace.id;

    const passwordHash =
      passwordChange.mode === "keep"
        ? undefined
        : passwordChange.mode === "remove"
          ? null
          : await hashPassword(passwordChange.value);

    const updated = await getDb().transaction(async (tx) => {
      const [row] = await tx
        .update(deckLinks)
        .set({ ...changes, ...(passwordHash === undefined ? {} : { passwordHash }) })
        .where(and(eq(deckLinks.id, linkId), eq(deckLinks.workspaceId, workspaceId), isNull(deckLinks.revokedAt)))
        .returning({ id: deckLinks.id });
      if (!row) return null;
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "deck_link.update",
          targetType: "deck_link",
          targetId: row.id,
          meta: {
            requireEmail: changes.requireEmail,
            allowDownload: changes.allowDownload,
            expiresAt: changes.expiresAt,
            password: passwordChange.mode,
          },
        },
        tx,
      );
      return row;
    });
    if (!updated) return fail("This link was revoked or no longer exists.");

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

/** Turns a link off for good: the viewer refuses it and stops recording time. */
export async function revokeDeckLinkAction(slug: string, linkId: string): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(linkId);
    if (!id.success) return fail("That link was not found.");
    const workspaceId = ctx.workspace.id;

    const revoked = await getDb().transaction(async (tx) => {
      const [row] = await tx
        .update(deckLinks)
        .set({ revokedAt: new Date() })
        .where(and(eq(deckLinks.id, id.data), eq(deckLinks.workspaceId, workspaceId), isNull(deckLinks.revokedAt)))
        .returning({ id: deckLinks.id });
      if (!row) return null;
      await recordAudit(
        { workspaceId, actorType: "user", actorId: ctx.user.id, action: "deck_link.revoke", targetType: "deck_link", targetId: row.id },
        tx,
      );
      return row;
    });
    if (!revoked) return fail("This link was already revoked or no longer exists.");

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
