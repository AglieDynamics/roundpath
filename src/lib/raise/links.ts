import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { companies, deckLinkViews, deckLinks, decks, files, rateLimits, user, workspaceMembers, workspaces } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { hmacSha256Hex, safeEqual, sha256Hex } from "@/lib/crypto";
import { env } from "@/lib/env";
import { absoluteUrl } from "@/lib/http";
import { enqueueJob } from "@/lib/jobs/queue";
import { versionLabel } from "@/lib/raise/decks-rules";
import {
  ACCESS_COOKIE_MAX_AGE_SECONDS,
  accessCookieName,
  accessSigningInput,
  claimsFresh,
  encodeAccessBody,
  nextGate,
  parseAccessCookie,
  serializeAccessCookie,
  type AccessClaims,
  type Gate,
} from "@/lib/raise/links-access";
import { VIEW_SESSION_IDLE_MS, applyBeat, isLinkSlug, linkState, windowStart } from "@/lib/raise/links-rules";

/**
 * Public side of tracked deck links: resolving a slug, the password and email gates (an
 * HMAC-signed cookie per link), viewing sessions and time-per-page beacons. Nothing here
 * trusts the client beyond the values it validates.
 */

export type PublicLink = {
  id: string;
  workspaceId: string;
  workspaceSlug: string;
  companyName: string;
  recipientLabel: string;
  requireEmail: boolean;
  allowDownload: boolean;
  expiresAt: Date | null;
  revokedAt: Date | null;
  passwordHash: string | null;
  /** Short digest of the password hash; changes whenever the password does. */
  passwordFingerprint: string | null;
  deck: { id: string; label: string; version: number };
  file: { id: string; storageKey: string; filename: string; contentType: string; pageCount: number | null };
};

export async function findPublicLink(slug: string): Promise<PublicLink | null> {
  if (!isLinkSlug(slug)) return null;
  const [row] = await getDb()
    .select({
      link: deckLinks,
      deck: { id: decks.id, label: decks.label, version: decks.version },
      file: {
        id: files.id,
        storageKey: files.storageKey,
        filename: files.filename,
        contentType: files.contentType,
        pageCount: files.pageCount,
      },
      workspaceName: workspaces.name,
      workspaceSlug: workspaces.slug,
      companyName: companies.name,
    })
    .from(deckLinks)
    .innerJoin(decks, eq(decks.id, deckLinks.deckId))
    .innerJoin(files, and(eq(files.id, decks.fileId), eq(files.status, "ready")))
    .innerJoin(workspaces, eq(workspaces.id, deckLinks.workspaceId))
    .leftJoin(companies, eq(companies.workspaceId, deckLinks.workspaceId))
    .where(eq(deckLinks.slug, slug))
    .limit(1);
  if (!row) return null;
  const { link } = row;
  return {
    id: link.id,
    workspaceId: link.workspaceId,
    workspaceSlug: row.workspaceSlug,
    companyName: row.companyName ?? row.workspaceName,
    recipientLabel: link.recipientLabel,
    requireEmail: link.requireEmail,
    allowDownload: link.allowDownload,
    expiresAt: link.expiresAt,
    revokedAt: link.revokedAt,
    passwordHash: link.passwordHash,
    passwordFingerprint: link.passwordHash ? sha256Hex(link.passwordHash).slice(0, 32) : null,
    deck: row.deck,
    file: row.file,
  };
}

// ---------- access cookie ----------

function signAccess(linkId: string, body: string): string {
  return hmacSha256Hex(env.APP_ENCRYPTION_KEY, accessSigningInput(linkId, body));
}

/** Cookies are Secure whenever the app is served over HTTPS (always in production). */
function cookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: new URL(env.APP_URL).protocol === "https:",
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** The viewer's verified, unexpired claims for this link, or null. */
export async function readAccessClaims(linkId: string): Promise<AccessClaims | null> {
  const raw = (await cookies()).get(accessCookieName(linkId))?.value;
  if (!raw) return null;
  const parsed = parseAccessCookie(raw);
  if (!parsed || !safeEqual(parsed.mac, signAccess(linkId, parsed.body))) return null;
  return claimsFresh(parsed.claims, nowSeconds()) ? parsed.claims : null;
}

/** Records a passed gate in the link's access cookie, keeping gates passed earlier. */
export async function grantAccess(linkId: string, grant: { pw: string } | { email: string }): Promise<void> {
  const current = await readAccessClaims(linkId);
  const claims: AccessClaims = {
    pw: "pw" in grant ? grant.pw : (current?.pw ?? null),
    email: "email" in grant ? grant.email : (current?.email ?? null),
    iat: nowSeconds(),
  };
  const body = encodeAccessBody(claims);
  (await cookies()).set(
    accessCookieName(linkId),
    serializeAccessCookie(body, signAccess(linkId, body)),
    cookieOptions(ACCESS_COOKIE_MAX_AGE_SECONDS),
  );
}

export async function viewerGate(link: PublicLink): Promise<{ gate: Gate; claims: AccessClaims | null }> {
  const claims = await readAccessClaims(link.id);
  return { gate: nextGate(link, claims), claims };
}

/**
 * A link a viewer may read right now: it exists, is neither revoked nor expired, and every
 * gate is passed. Used by every route that serves bytes or records views.
 */
export async function resolveReadableLink(slug: string): Promise<{ link: PublicLink; claims: AccessClaims | null } | null> {
  const link = await findPublicLink(slug);
  if (!link || linkState(link, new Date()) !== "active") return null;
  const { gate, claims } = await viewerGate(link);
  return gate === "open" ? { link, claims } : null;
}

// ---------- visitors ----------

const VISITOR_COOKIE = "rp_visitor";
const VISITOR_MAX_AGE_SECONDS = 365 * 86_400;

/** The browser's random visitor token, if it has one. */
export async function readVisitorToken(): Promise<string | null> {
  const raw = (await cookies()).get(VISITOR_COOKIE)?.value;
  return raw && /^[A-Za-z0-9_-]{22}$/.test(raw) ? raw : null;
}

export async function setVisitorToken(token: string): Promise<void> {
  (await cookies()).set(VISITOR_COOKIE, token, cookieOptions(VISITOR_MAX_AGE_SECONDS));
}

/**
 * The visitor id stored with views: derived per link, so one browser's views of different
 * founders' links can't be joined up from the database.
 */
export function visitorIdFor(linkId: string, token: string): string {
  return hmacSha256Hex(env.APP_ENCRYPTION_KEY, `deck-visitor:v1:${linkId}:${token}`).slice(0, 32);
}

// ---------- attempt limits ----------

/** Counts one attempt in a fixed window; false once the limit is passed. */
export async function consumeAttempt(key: string, limit: number, windowMs: number): Promise<boolean> {
  const [row] = await getDb()
    .insert(rateLimits)
    .values({ key, windowStart: windowStart(new Date(), windowMs), count: 1 })
    .onConflictDoUpdate({
      target: [rateLimits.key, rateLimits.windowStart],
      set: { count: sql`${rateLimits.count} + 1` },
    })
    .returning({ count: rateLimits.count });
  return (row?.count ?? 1) <= limit;
}

// ---------- views ----------

type RequestMeta = { ip: string | null; userAgent: string | null };

/**
 * Starts (or, within the idle window, continues) the visitor's viewing session. A new session
 * is audited, and the link's first ever view emails the workspace owners.
 */
export async function openView(
  link: PublicLink,
  input: { visitorId: string; viewerEmail: string | null } & RequestMeta,
): Promise<{ viewId: string }> {
  const now = new Date();
  const result = await getDb().transaction(async (tx) => {
    // Serialises opens per link so "first view" is decided exactly once.
    await tx.select({ id: deckLinks.id }).from(deckLinks).where(eq(deckLinks.id, link.id)).for("update");

    const [latest] = await tx
      .select({ id: deckLinkViews.id, lastSeenAt: deckLinkViews.lastSeenAt, viewerEmail: deckLinkViews.viewerEmail })
      .from(deckLinkViews)
      .where(and(eq(deckLinkViews.linkId, link.id), eq(deckLinkViews.visitorId, input.visitorId)))
      .orderBy(desc(deckLinkViews.lastSeenAt))
      .limit(1);
    if (
      latest &&
      latest.viewerEmail === input.viewerEmail &&
      now.getTime() - latest.lastSeenAt.getTime() < VIEW_SESSION_IDLE_MS
    ) {
      return { viewId: latest.id, first: false, created: false };
    }

    const [earlier] = await tx
      .select({ id: deckLinkViews.id })
      .from(deckLinkViews)
      .where(eq(deckLinkViews.linkId, link.id))
      .limit(1);
    const [view] = await tx
      .insert(deckLinkViews)
      .values({
        linkId: link.id,
        visitorId: input.visitorId,
        viewerEmail: input.viewerEmail,
        startedAt: now,
        lastSeenAt: now,
        ip: input.ip,
        userAgent: input.userAgent?.slice(0, 400) ?? null,
      })
      .returning({ id: deckLinkViews.id });
    await recordAudit(
      {
        workspaceId: link.workspaceId,
        actorType: "public",
        action: "deck_link.view",
        targetType: "deck_link",
        targetId: link.id,
        meta: { viewId: view!.id, deckId: link.deck.id },
        ip: input.ip,
        userAgent: input.userAgent,
      },
      tx,
    );
    return { viewId: view!.id, first: !earlier, created: true };
  });

  if (result.first) await notifyFirstView(link, input.viewerEmail);
  return { viewId: result.viewId };
}

/** Adds one time-per-page beacon to a view that belongs to this link and visitor. */
export async function recordBeat(
  link: PublicLink,
  input: { viewId: string; visitorId: string; page: number; ms: number },
): Promise<boolean> {
  return getDb().transaction(async (tx) => {
    const [view] = await tx
      .select({ pageMs: deckLinkViews.pageMs, totalMs: deckLinkViews.totalMs, lastSeenAt: deckLinkViews.lastSeenAt })
      .from(deckLinkViews)
      .where(
        and(
          eq(deckLinkViews.id, input.viewId),
          eq(deckLinkViews.linkId, link.id),
          eq(deckLinkViews.visitorId, input.visitorId),
        ),
      )
      .for("update");
    if (!view) return false;
    const next = applyBeat(view, { page: input.page, ms: input.ms }, link.file.pageCount, new Date());
    await tx
      .update(deckLinkViews)
      .set({ pageMs: next.pageMs, totalMs: next.totalMs, lastSeenAt: next.lastSeenAt })
      .where(eq(deckLinkViews.id, input.viewId));
    return true;
  });
}

/** Marks the visitor's latest session of this link as downloaded; returns its id. */
export async function markDownloaded(linkId: string, visitorId: string): Promise<string | null> {
  const db = getDb();
  const [latest] = await db
    .select({ id: deckLinkViews.id })
    .from(deckLinkViews)
    .where(and(eq(deckLinkViews.linkId, linkId), eq(deckLinkViews.visitorId, visitorId)))
    .orderBy(desc(deckLinkViews.lastSeenAt))
    .limit(1);
  if (!latest) return null;
  await db.update(deckLinkViews).set({ downloaded: true }).where(eq(deckLinkViews.id, latest.id));
  return latest.id;
}

async function notifyFirstView(link: PublicLink, viewerEmail: string | null): Promise<void> {
  const owners = await getDb()
    .select({ id: user.id, email: user.email })
    .from(workspaceMembers)
    .innerJoin(user, eq(user.id, workspaceMembers.userId))
    .where(and(eq(workspaceMembers.workspaceId, link.workspaceId), eq(workspaceMembers.role, "owner")));

  const detailUrl = absoluteUrl(`/w/${link.workspaceSlug}/raise/decks/links/${link.id}`, env.APP_URL);
  const deckName = `${link.deck.label} (${versionLabel(link.deck.version)})`;
  const text = [
    `${link.recipientLabel} opened ${deckName} for the first time${viewerEmail ? `, as ${viewerEmail}` : ""}.`,
    "",
    "See time per page and every view of this link:",
    detailUrl,
    "",
    "You get this email once per link, on its first view.",
  ].join("\n");

  for (const owner of owners) {
    await enqueueJob(
      "email.send",
      { to: owner.email, subject: `${link.recipientLabel} opened your deck`, text },
      { dedupeKey: `deck_link.first_view:${link.id}:${owner.id}` },
    );
  }
}
