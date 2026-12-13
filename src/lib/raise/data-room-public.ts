import "server-only";
import { randomInt } from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import { cookies } from "next/headers";
import { z } from "zod";
import { getDb } from "@/db";
import {
  auditEvents,
  companies,
  dataRoomAccessLog,
  dataRoomFiles,
  dataRoomFolders,
  dataRoomGrants,
  files,
  raiseInvestors,
  subscriptions,
  user,
  workspaceMembers,
  workspaces,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { hmacSha256Hex, randomToken, safeEqual } from "@/lib/crypto";
import { canView, computeAccess } from "@/lib/entitlements";
import { env } from "@/lib/env";
import { absoluteUrl } from "@/lib/http";
import { enqueueJob } from "@/lib/jobs/queue";
import { VERIFY_AUDIT_ACTION, countAttempt, grantDetailPath } from "@/lib/raise/data-room";
import {
  ACCESS_COOKIE,
  ACCESS_TTL_SECONDS,
  CODE_COOKIE,
  CODE_TTL_SECONDS,
  accessSigningInput,
  accessValid,
  challengeLive,
  codeSigningInput,
  encodeAccess,
  encodeChallenge,
  parseAccessCookie,
  parseChallengeCookie,
  roomCookiePath,
  serializeSigned,
  type CodeChallenge,
} from "@/lib/raise/data-room-access";
import {
  ROOM_CODE_LENGTH,
  ROOM_CODE_TTL_MINUTES,
  downloadFilename,
  grantRecipientLabel,
  opensInViewer,
  roomState,
  type AccessAction,
  type RoomState,
} from "@/lib/raise/data-room-rules";
import { isLinkSlug } from "@/lib/raise/links-rules";
import { createDownloadUrl } from "@/lib/storage";

/**
 * Public side of the data room (/room/[slug]): resolving a grant, proving control of its
 * email with a one-time code, the signed access cookie, and the per-file access log. No
 * RoundPath login: the slug is the capability and the verified email is the identity.
 */

export type RoomGrant = {
  id: string;
  slug: string;
  workspaceId: string;
  workspaceSlug: string;
  companyName: string;
  recipientEmail: string;
  investorName: string | null;
  folderIds: string[];
  allowDownload: boolean;
  expiresAt: Date | null;
  revokedAt: Date | null;
  /** The workspace still has the data room (paid, trial or read-only after a downgrade). */
  workspaceHasDataRoom: boolean;
};

export type RequestMeta = { ip: string | null; userAgent: string | null };

export async function findRoomGrant(slug: string): Promise<RoomGrant | null> {
  if (!isLinkSlug(slug)) return null;
  const [row] = await getDb()
    .select({
      grant: dataRoomGrants,
      workspaceName: workspaces.name,
      workspaceSlug: workspaces.slug,
      companyName: companies.name,
      investorName: raiseInvestors.name,
      subscription: {
        plan: subscriptions.plan,
        status: subscriptions.status,
        seats: subscriptions.seats,
        trialPlan: subscriptions.trialPlan,
        trialEndsAt: subscriptions.trialEndsAt,
        trialUsedAt: subscriptions.trialUsedAt,
        readOnlyPlan: subscriptions.readOnlyPlan,
        readOnlyUntil: subscriptions.readOnlyUntil,
        cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
        currentPeriodEnd: subscriptions.currentPeriodEnd,
      },
    })
    .from(dataRoomGrants)
    .innerJoin(workspaces, eq(workspaces.id, dataRoomGrants.workspaceId))
    .leftJoin(companies, eq(companies.workspaceId, dataRoomGrants.workspaceId))
    .leftJoin(
      raiseInvestors,
      and(eq(raiseInvestors.id, dataRoomGrants.raiseInvestorId), eq(raiseInvestors.workspaceId, dataRoomGrants.workspaceId)),
    )
    .leftJoin(subscriptions, eq(subscriptions.workspaceId, dataRoomGrants.workspaceId))
    .where(eq(dataRoomGrants.slug, slug))
    .limit(1);
  if (!row) return null;
  const { grant } = row;
  return {
    id: grant.id,
    slug: grant.slug,
    workspaceId: grant.workspaceId,
    workspaceSlug: row.workspaceSlug,
    companyName: row.companyName ?? row.workspaceName,
    recipientEmail: grant.recipientEmail,
    investorName: row.investorName,
    folderIds: grant.folderIds,
    allowDownload: grant.allowDownload,
    expiresAt: grant.expiresAt,
    revokedAt: grant.revokedAt,
    workspaceHasDataRoom: canView(computeAccess(row.subscription), "raise_crm"),
  };
}

export function currentRoomState(grant: RoomGrant): RoomState {
  return roomState(grant, grant.workspaceHasDataRoom, new Date());
}

// ---------- cookies ----------

const nowSeconds = () => Math.floor(Date.now() / 1000);

function sign(input: string): string {
  return hmacSha256Hex(env.APP_ENCRYPTION_KEY, input);
}

/** Cookies are Secure whenever the app is served over HTTPS (always in production). */
function cookieOptions(slug: string, maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: new URL(env.APP_URL).protocol === "https:",
    sameSite: "lax" as const,
    path: roomCookiePath(slug),
    maxAge: maxAgeSeconds,
  };
}

/** The email this browser proved it controls for the grant, while that proof still counts. */
export async function readVerifiedEmail(grant: RoomGrant): Promise<string | null> {
  const raw = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!raw) return null;
  const parsed = parseAccessCookie(raw);
  if (!parsed || !safeEqual(parsed.mac, sign(accessSigningInput(grant.id, parsed.body)))) return null;
  return accessValid(parsed.claims, grant.recipientEmail, nowSeconds()) ? parsed.claims.email : null;
}

async function readChallenge(): Promise<{ challenge: CodeChallenge; mac: string } | null> {
  const raw = (await cookies()).get(CODE_COOKIE)?.value;
  const parsed = raw ? parseChallengeCookie(raw) : null;
  return parsed && challengeLive(parsed.challenge, nowSeconds()) ? { challenge: parsed.challenge, mac: parsed.mac } : null;
}

/** A code was emailed to this browser's viewer in the last ten minutes, so the page can ask for it. */
export async function hasLiveChallenge(): Promise<boolean> {
  return (await readChallenge()) !== null;
}

/** Forgets this browser's verification for the room ("Not you?"). */
export async function leaveRoom(slug: string): Promise<void> {
  const store = await cookies();
  store.delete({ name: ACCESS_COOKIE, path: roomCookiePath(slug) });
  store.delete({ name: CODE_COOKIE, path: roomCookiePath(slug) });
}

// ---------- attempt limits ----------

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

async function withinLimits(checks: readonly [key: string, limit: number, windowMs: number][]): Promise<boolean> {
  // Every check counts, so a caller over one limit keeps spending the others.
  const results = await Promise.all(checks.map(([key, limit, windowMs]) => countAttempt(key, limit, windowMs)));
  return results.every(Boolean);
}

/** Opening and downloading files: generous for real reading, a ceiling for scripted floods. */
async function allowFileRequest(grant: RoomGrant, ip: string | null): Promise<boolean> {
  return countAttempt(`data_room.file:${grant.id}:${ip ?? "unknown"}`, 300, HOUR_MS);
}

// ---------- one-time codes ----------

export type SendCodeResult = "sent" | "too_many";

/**
 * Emails a fresh 6-digit code to the grant's address and sets the matching challenge cookie.
 * Sends are limited per grant and per network address, and the code goes only to the grant's
 * email. It is never logged or audited; the only copy on our side is the queued email's text,
 * which is useless without this browser's challenge cookie.
 */
export async function sendRoomCode(grant: RoomGrant, meta: RequestMeta): Promise<SendCodeResult> {
  const ip = meta.ip ?? "unknown";
  const allowed = await withinLimits([
    [`data_room.code_send.hour:${grant.id}`, 5, HOUR_MS],
    [`data_room.code_send.day:${grant.id}`, 20, DAY_MS],
    [`data_room.code_send.ip:${ip}`, 20, HOUR_MS],
  ]);
  if (!allowed) return "too_many";

  const code = String(randomInt(0, 10 ** ROOM_CODE_LENGTH)).padStart(ROOM_CODE_LENGTH, "0");
  const challenge: CodeChallenge = { nonce: randomToken(12), exp: nowSeconds() + CODE_TTL_SECONDS };
  const mac = sign(codeSigningInput(grant.id, grant.recipientEmail, code, challenge));
  (await cookies()).set(CODE_COOKIE, serializeSigned(encodeChallenge(challenge), mac), cookieOptions(grant.slug, CODE_TTL_SECONDS));

  await enqueueJob("email.send", {
    to: grant.recipientEmail,
    subject: `Your code for the ${grant.companyName} data room`,
    text: [
      `Your code is ${code}`,
      "",
      `Enter it on the data room page to confirm your email. It works for ${ROOM_CODE_TTL_MINUTES} minutes, in the browser where you asked for it.`,
      "",
      "If you didn’t ask for this code, you can ignore this email. Nobody can open the data room without it.",
    ].join("\n"),
  });
  await recordAudit({
    workspaceId: grant.workspaceId,
    actorType: "public",
    action: "data_room.code_send",
    targetType: "data_room_grant",
    targetId: grant.id,
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  return "sent";
}

export type VerifyCodeResult = "verified" | "wrong" | "expired" | "too_many";

/**
 * Checks a typed code against this browser's challenge, in constant time. Attempts are
 * limited per emailed code, per grant and per network address, and counted before the
 * comparison. A match replaces the challenge with a 30-day access cookie.
 */
export async function verifyRoomCode(grant: RoomGrant, code: string, meta: RequestMeta): Promise<VerifyCodeResult> {
  const live = await readChallenge();
  if (!live) return "expired";

  const ip = meta.ip ?? "unknown";
  const allowed = await withinLimits([
    [`data_room.code_try.challenge:${grant.id}:${live.challenge.nonce}`, 5, DAY_MS],
    [`data_room.code_try.day:${grant.id}`, 30, DAY_MS],
    [`data_room.code_try.ip:${ip}`, 50, HOUR_MS],
  ]);
  if (!allowed) return "too_many";

  const expected = sign(codeSigningInput(grant.id, grant.recipientEmail, code, live.challenge));
  if (!safeEqual(live.mac, expected)) return "wrong";

  const store = await cookies();
  store.delete({ name: CODE_COOKIE, path: roomCookiePath(grant.slug) });
  const body = encodeAccess({ email: grant.recipientEmail, iat: nowSeconds() });
  store.set(
    ACCESS_COOKIE,
    serializeSigned(body, sign(accessSigningInput(grant.id, body))),
    cookieOptions(grant.slug, ACCESS_TTL_SECONDS),
  );
  await recordVerification(grant, meta);
  return "verified";
}

/** Audits the confirmation; the grant's first one emails the workspace owners. */
async function recordVerification(grant: RoomGrant, meta: RequestMeta): Promise<void> {
  const first = await getDb().transaction(async (tx) => {
    // Serialises confirmations per grant so "first open" is decided exactly once.
    await tx.select({ id: dataRoomGrants.id }).from(dataRoomGrants).where(eq(dataRoomGrants.id, grant.id)).for("update");
    const [earlier] = await tx
      .select({ id: auditEvents.id })
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.targetType, "data_room_grant"),
          eq(auditEvents.targetId, grant.id),
          eq(auditEvents.action, VERIFY_AUDIT_ACTION),
        ),
      )
      .limit(1);
    await recordAudit(
      {
        workspaceId: grant.workspaceId,
        actorType: "public",
        action: VERIFY_AUDIT_ACTION,
        targetType: "data_room_grant",
        targetId: grant.id,
        meta: { email: grant.recipientEmail },
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      tx,
    );
    return !earlier;
  });
  if (first) await notifyFirstOpen(grant);
}

async function notifyFirstOpen(grant: RoomGrant): Promise<void> {
  const owners = await getDb()
    .select({ id: user.id, email: user.email })
    .from(workspaceMembers)
    .innerJoin(user, eq(user.id, workspaceMembers.userId))
    .where(and(eq(workspaceMembers.workspaceId, grant.workspaceId), eq(workspaceMembers.role, "owner")));

  const recipient = grantRecipientLabel(grant);
  const text = [
    `${recipient} confirmed their email (${grant.recipientEmail}) and opened your data room for the first time.`,
    "",
    "See which files they view and download:",
    absoluteUrl(grantDetailPath(grant.workspaceSlug, grant.id), env.APP_URL),
    "",
    "You get this email once per person you share the data room with.",
  ].join("\n");

  for (const owner of owners) {
    await enqueueJob(
      "email.send",
      { to: owner.email, subject: `${recipient} opened your data room`, text },
      { dedupeKey: `data_room.first_open:${grant.id}:${owner.id}` },
    );
  }
}

// ---------- reading the room ----------

/**
 * A grant the browser may read right now: it exists, is active, its workspace still has the
 * data room, and the browser holds a valid access cookie for its current email. Every route
 * that serves bytes or records access goes through here.
 */
export async function resolveReadableGrant(slug: string): Promise<{ grant: RoomGrant; email: string } | null> {
  // Read the request first: it marks the caller as dynamic before anything touches config.
  const store = await cookies();
  if (!store.has(ACCESS_COOKIE)) return null;
  const grant = await findRoomGrant(slug);
  if (!grant || currentRoomState(grant) !== "active") return null;
  const email = await readVerifiedEmail(grant);
  return email ? { grant, email } : null;
}

export type RoomFile = {
  id: string;
  label: string;
  contentType: string;
  sizeBytes: number;
  createdAt: Date;
};

export type RoomFolder = { id: string; name: string; files: RoomFile[] };

/** The grant's folders in the founder's order, with their ready files. Nothing outside them. */
export async function listRoomFolders(grant: RoomGrant): Promise<RoomFolder[]> {
  if (grant.folderIds.length === 0) return [];
  const db = getDb();
  const [folders, fileRows] = await Promise.all([
    db
      .select({ id: dataRoomFolders.id, name: dataRoomFolders.name })
      .from(dataRoomFolders)
      .where(and(eq(dataRoomFolders.workspaceId, grant.workspaceId), inArray(dataRoomFolders.id, grant.folderIds)))
      .orderBy(asc(dataRoomFolders.position), asc(dataRoomFolders.createdAt)),
    db
      .select({
        id: dataRoomFiles.id,
        folderId: dataRoomFiles.folderId,
        label: dataRoomFiles.label,
        contentType: files.contentType,
        sizeBytes: files.sizeBytes,
        createdAt: dataRoomFiles.createdAt,
      })
      .from(dataRoomFiles)
      .innerJoin(files, and(eq(files.id, dataRoomFiles.fileId), eq(files.status, "ready")))
      .where(and(eq(dataRoomFiles.workspaceId, grant.workspaceId), inArray(dataRoomFiles.folderId, grant.folderIds)))
      .orderBy(asc(dataRoomFiles.label), asc(dataRoomFiles.createdAt)),
  ]);
  const byFolder = Map.groupBy(fileRows, (f) => f.folderId);
  return folders.map((folder) => ({
    ...folder,
    files: (byFolder.get(folder.id) ?? []).map((f) => ({
      id: f.id,
      label: f.label,
      contentType: f.contentType,
      sizeBytes: f.sizeBytes,
      createdAt: f.createdAt,
    })),
  }));
}

export type RoomFileRecord = RoomFile & { folderName: string; storageKey: string; filename: string; fileId: string };

/** One file, only if it sits in a folder the grant covers. Ids from the URL are checked here. */
export async function findRoomFile(grant: RoomGrant, dataRoomFileId: string): Promise<RoomFileRecord | null> {
  if (grant.folderIds.length === 0 || !z.uuid().safeParse(dataRoomFileId).success) return null;
  const [row] = await getDb()
    .select({
      id: dataRoomFiles.id,
      label: dataRoomFiles.label,
      createdAt: dataRoomFiles.createdAt,
      folderName: dataRoomFolders.name,
      fileId: files.id,
      storageKey: files.storageKey,
      filename: files.filename,
      contentType: files.contentType,
      sizeBytes: files.sizeBytes,
    })
    .from(dataRoomFiles)
    .innerJoin(dataRoomFolders, eq(dataRoomFolders.id, dataRoomFiles.folderId))
    .innerJoin(files, and(eq(files.id, dataRoomFiles.fileId), eq(files.status, "ready")))
    .where(
      and(
        eq(dataRoomFiles.id, dataRoomFileId),
        eq(dataRoomFiles.workspaceId, grant.workspaceId),
        inArray(dataRoomFiles.folderId, grant.folderIds),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** Writes the per-file access log entry and its audit event together. */
async function recordRoomAccess(
  grant: RoomGrant,
  file: RoomFileRecord,
  input: { action: AccessAction; email: string } & RequestMeta,
): Promise<void> {
  await getDb().transaction(async (tx) => {
    const [entry] = await tx
      .insert(dataRoomAccessLog)
      .values({ grantId: grant.id, dataRoomFileId: file.id, action: input.action, viewerEmail: input.email, ip: input.ip })
      .returning({ id: dataRoomAccessLog.id });
    await recordAudit(
      {
        workspaceId: grant.workspaceId,
        actorType: "public",
        action: input.action === "view" ? "data_room.file_view" : "data_room.file_download",
        targetType: "data_room_file",
        targetId: file.id,
        meta: { grantId: grant.id, fileId: file.fileId, logId: entry!.id, email: input.email },
        ip: input.ip,
        userAgent: input.userAgent,
      },
      tx,
    );
  });
}

export type ServeResult =
  | { status: "ok"; url: string }
  /** Unknown, ended or unverified: the room page explains which. */
  | { status: "unreadable" }
  /** Not a file in the grant's folders. */
  | { status: "missing" }
  /** A view of a download-only type, or a download the grant doesn't allow. */
  | { status: "not_allowed" }
  | { status: "too_many" };

/**
 * One view or download: re-checks the grant and this browser's verification, confines the
 * file to the grant's folders, logs the access with the verified email, then hands back a
 * 60-second presigned URL to redirect to.
 */
export async function serveRoomFile(
  slug: string,
  dataRoomFileId: string,
  action: AccessAction,
  meta: RequestMeta,
): Promise<ServeResult> {
  const readable = await resolveReadableGrant(slug);
  if (!readable) return { status: "unreadable" };
  const { grant, email } = readable;
  const file = await findRoomFile(grant, dataRoomFileId);
  if (!file) return { status: "missing" };
  const allowed = action === "view" ? opensInViewer(file.contentType) : grant.allowDownload;
  if (!allowed) return { status: "not_allowed" };
  if (!(await allowFileRequest(grant, meta.ip))) return { status: "too_many" };

  await recordRoomAccess(grant, file, { action, email, ...meta });
  const url = await createDownloadUrl(file.storageKey, {
    filename: action === "download" ? downloadFilename(file.label, file.filename) : file.filename,
    contentType: file.contentType,
    inline: action === "view",
  });
  return { status: "ok", url };
}
