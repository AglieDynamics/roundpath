import "server-only";
import { and, eq, isNotNull } from "drizzle-orm";
import { getDb } from "@/db";
import { account } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { hitRateLimit } from "@/lib/api/rate-limit";
import { getAuth } from "@/lib/auth";
import { getCurrentUser } from "@/lib/session";
import { accountReauth, RECENT_SIGN_IN_MINUTES, type AccountReauth } from "./confirmation";

/**
 * Proving it's really the person before their account is deleted: their password where the
 * account has one (checked with Better Auth's own hasher), else a sign-in from the last few
 * minutes. Password attempts are rate-limited here, because Better Auth's limits only cover its
 * HTTP routes, not server calls.
 */

/** Better Auth's provider id for email and password sign-in. */
const CREDENTIAL_PROVIDER = "credential";
const PASSWORD_ATTEMPTS = 5;
const PASSWORD_WINDOW_MS = 15 * 60_000;

export const SIGN_IN_AGAIN = `For your safety, deleting your account needs a sign-in from the last ${RECENT_SIGN_IN_MINUTES} minutes. Sign in again, then delete it.`;

async function passwordHash(userId: string): Promise<string | null> {
  const [row] = await getDb()
    .select({ password: account.password })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, CREDENTIAL_PROVIDER), isNotNull(account.password)))
    .limit(1);
  return row?.password ?? null;
}

/** When this request's session began; null unless the session is the person's own. */
async function signedInAt(userId: string): Promise<Date | null> {
  const user = await getCurrentUser();
  return user?.id === userId ? user.signedInAt : null;
}

/** What deleting the account needs from the person right now, for the account page. */
export async function accountReauthFor(userId: string): Promise<AccountReauth> {
  const [hash, at] = await Promise.all([passwordHash(userId), signedInAt(userId)]);
  return accountReauth({ hasPassword: hash !== null, signedInAt: at, now: new Date() });
}

/** Checks the password, or the sign-in's age for accounts without one. */
export async function confirmIdentity(userId: string, password: string): Promise<ActionResult> {
  const hash = await passwordHash(userId);
  if (hash === null) {
    const step = accountReauth({ hasPassword: false, signedInAt: await signedInAt(userId), now: new Date() });
    return step === "recent_sign_in" ? ok(null) : fail(SIGN_IN_AGAIN, { signIn: "Sign in again to continue." });
  }
  if (password === "") return fail("Enter your password to confirm.", { password: "Enter your password" });

  const limit = await hitRateLimit(`account.delete.password:${userId}`, PASSWORD_ATTEMPTS, PASSWORD_WINDOW_MS);
  if (!limit.allowed) {
    const minutes = Math.ceil(limit.retryAfterSeconds / 60);
    return fail(`Too many tries. Wait ${minutes} ${minutes === 1 ? "minute" : "minutes"}, then enter your password again.`);
  }
  const { password: hasher } = await getAuth().$context;
  if (password.length > hasher.config.maxPasswordLength || !(await hasher.verify({ hash, password }))) {
    return fail("That password isn’t right.", { password: "Check your password and try again" });
  }
  return ok(null);
}
