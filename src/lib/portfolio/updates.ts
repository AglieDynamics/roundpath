import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { companyUpdates, portfolioCompanies, subscriptions, user, workspaceMembers, workspaces } from "@/db/schema";
import { hmacSha256Hex, safeEqual } from "@/lib/crypto";
import { canUse, computeAccess } from "@/lib/entitlements";
import { env } from "@/lib/env";
import { integer, money } from "@/lib/format";
import { absoluteUrl } from "@/lib/http";
import { enqueueJob } from "@/lib/jobs/queue";
import { effectiveRunway } from "./companies-rules";
import {
  SUBMITTER_COOKIE_MAX_AGE_SECONDS,
  encodeSubmitterBody,
  parseSubmitterCookie,
  serializeSubmitterCookie,
  submitterClaimsFresh,
  submitterCookieName,
  submitterSigningInput,
  withSubmittedUpdate,
  type SubmitterClaims,
} from "./updates-cookie";
import { isUpdateSlug, periodLabel, runwayLabel } from "./updates-rules";

/**
 * Public side of founder monthly updates (/u/[slug]): resolving the link, the submitter
 * cookie that allows edits, and telling the investor an update arrived. Nothing here
 * trusts the browser beyond the values it validates.
 */

export type UpdateTarget = {
  companyId: string;
  companyName: string;
  updatesEnabled: boolean;
  workspaceId: string;
  workspaceName: string;
  workspaceSlug: string;
  /** The investor's plan still includes Portfolio with write access. */
  workspaceAccepts: boolean;
};

export async function findUpdateTarget(slug: string): Promise<UpdateTarget | null> {
  if (!isUpdateSlug(slug)) return null;
  const [row] = await getDb()
    .select({
      companyId: portfolioCompanies.id,
      companyName: portfolioCompanies.name,
      updatesEnabled: portfolioCompanies.updatesEnabled,
      workspaceId: workspaces.id,
      workspaceName: workspaces.name,
      workspaceSlug: workspaces.slug,
      subscription: subscriptions,
    })
    .from(portfolioCompanies)
    .innerJoin(workspaces, eq(workspaces.id, portfolioCompanies.workspaceId))
    .leftJoin(subscriptions, eq(subscriptions.workspaceId, portfolioCompanies.workspaceId))
    .where(eq(portfolioCompanies.updateSlug, slug))
    .limit(1);
  if (!row) return null;
  const { subscription, ...target } = row;
  return { ...target, workspaceAccepts: canUse(computeAccess(subscription), "portfolio") };
}

export type PostedUpdate = {
  id: string;
  period: string;
  currency: string;
  mrr: number | null;
  burn: number | null;
  cash: number | null;
  runwayMonths: number | null;
  headcount: number | null;
  highlights: string | null;
  asks: string | null;
  submittedByEmail: string | null;
  submittedAt: Date;
};

export async function findPostedUpdate(companyId: string, period: string): Promise<PostedUpdate | null> {
  const [row] = await getDb()
    .select({
      id: companyUpdates.id,
      period: companyUpdates.period,
      currency: companyUpdates.currency,
      mrr: companyUpdates.mrr,
      burn: companyUpdates.burn,
      cash: companyUpdates.cash,
      runwayMonths: companyUpdates.runwayMonths,
      headcount: companyUpdates.headcount,
      highlights: companyUpdates.highlights,
      asks: companyUpdates.asks,
      submittedByEmail: companyUpdates.submittedByEmail,
      submittedAt: companyUpdates.submittedAt,
    })
    .from(companyUpdates)
    .where(and(eq(companyUpdates.companyId, companyId), eq(companyUpdates.period, period)))
    .limit(1);
  return row ?? null;
}

/** The currency of the company's most recent update, to preselect on the form. */
export async function lastReportedCurrency(companyId: string): Promise<string | null> {
  const [row] = await getDb()
    .select({ currency: companyUpdates.currency })
    .from(companyUpdates)
    .where(eq(companyUpdates.companyId, companyId))
    .orderBy(desc(companyUpdates.period))
    .limit(1);
  return row?.currency ?? null;
}

// ---------- submitter cookie ----------

const nowSeconds = () => Math.floor(Date.now() / 1000);

function sign(companyId: string, body: string): string {
  return hmacSha256Hex(env.APP_ENCRYPTION_KEY, submitterSigningInput(companyId, body));
}

/** The browser's verified, unexpired list of updates it sent for this company, or null. */
export async function readSubmitterClaims(companyId: string): Promise<SubmitterClaims | null> {
  const raw = (await cookies()).get(submitterCookieName(companyId))?.value;
  if (!raw) return null;
  const parsed = parseSubmitterCookie(raw);
  if (!parsed || !safeEqual(parsed.mac, sign(companyId, parsed.body))) return null;
  return submitterClaimsFresh(parsed.claims, nowSeconds()) ? parsed.claims : null;
}

/** Records that this browser sent `updateId`, so it can edit it within the edit window. */
export async function rememberSubmission(companyId: string, updateSlug: string, updateId: string): Promise<void> {
  const claims = withSubmittedUpdate(await readSubmitterClaims(companyId), updateId, nowSeconds());
  const body = encodeSubmitterBody(claims);
  (await cookies()).set(submitterCookieName(companyId), serializeSubmitterCookie(body, sign(companyId, body)), {
    httpOnly: true,
    secure: new URL(env.APP_URL).protocol === "https:",
    sameSite: "lax",
    path: `/u/${updateSlug}`,
    maxAge: SUBMITTER_COOKIE_MAX_AGE_SECONDS,
  });
}

// ---------- investor notification ----------

/** Emails the investor workspace's owners that a founder sent a monthly update. Edits are audited, not emailed. */
export async function notifyUpdateReceived(target: UpdateTarget, update: PostedUpdate): Promise<void> {
  const owners = await getDb()
    .select({ id: user.id, email: user.email })
    .from(workspaceMembers)
    .innerJoin(user, eq(user.id, workspaceMembers.userId))
    .where(and(eq(workspaceMembers.workspaceId, target.workspaceId), eq(workspaceMembers.role, "owner")));

  const month = periodLabel(update.period);
  const url = absoluteUrl(`/w/${target.workspaceSlug}/portfolio/companies/${target.companyId}`, env.APP_URL);
  const figures = [
    `MRR: ${money(update.mrr, update.currency)}`,
    `Net burn: ${money(update.burn, update.currency)}`,
    `Cash: ${money(update.cash, update.currency)}`,
    `Runway: ${runwayLabel(effectiveRunway(update))}`,
    `Headcount: ${integer(update.headcount)}`,
  ];
  const text = [
    `${target.companyName} sent their ${month} update${update.submittedByEmail ? ` (from ${update.submittedByEmail})` : ""}.`,
    "",
    ...figures,
    ...(update.highlights ? ["", "Highlights:", update.highlights] : []),
    ...(update.asks ? ["", "Asks:", update.asks] : []),
    "",
    "See the trend and every update:",
    url,
  ].join("\n");
  const subject = `${target.companyName} sent their ${month} update`;

  for (const owner of owners) {
    await enqueueJob(
      "email.send",
      { to: owner.email, subject, text },
      { dedupeKey: `company_update.received:${update.id}:${owner.id}` },
    );
  }
}
