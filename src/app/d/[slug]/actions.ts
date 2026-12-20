"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { verifyPassword } from "@/lib/crypto";
import { clientIp } from "@/lib/http";
import { LINK_PASSWORD_MAX } from "@/lib/raise/decks-rules";
import { consumeAttempt, findPublicLink, grantAccess, readAccessClaims } from "@/lib/raise/links";
import { linkState } from "@/lib/raise/links-rules";

/**
 * Public gate actions for tracked deck links. No session: the link slug is the capability,
 * and passing a gate is recorded in the link's signed access cookie.
 */

const PASSWORD_WINDOW_MS = 15 * 60_000;
const PASSWORD_ATTEMPTS_PER_VISITOR = 10;
const PASSWORD_ATTEMPTS_PER_LINK = 100;

const UNAVAILABLE = "This link isn’t available any more. Ask the person who shared it for a new one.";

async function activeLink(slug: string) {
  const link = await findPublicLink(slug);
  return link && linkState(link, new Date()) === "active" ? link : null;
}

const unlockSchema = z.object({ password: z.string().min(1, "Enter the password").max(LINK_PASSWORD_MAX) });

export async function unlockDeckLinkAction(slug: string, input: z.input<typeof unlockSchema>): Promise<ActionResult> {
  try {
    const parsed = unlockSchema.safeParse(input);
    if (!parsed.success) return fail("Enter the password.", zodFieldErrors(parsed.error));
    const link = await activeLink(slug);
    if (!link) return fail(UNAVAILABLE);
    if (!link.passwordHash || !link.passwordFingerprint) return ok(null);

    const ip = clientIp(await headers()) ?? "unknown";
    const allowed =
      (await consumeAttempt(`deck_link.password:${link.id}:${ip}`, PASSWORD_ATTEMPTS_PER_VISITOR, PASSWORD_WINDOW_MS)) &&
      (await consumeAttempt(`deck_link.password:${link.id}`, PASSWORD_ATTEMPTS_PER_LINK, PASSWORD_WINDOW_MS));
    if (!allowed) return fail("Too many attempts. Wait 15 minutes, then try again.");

    if (!(await verifyPassword(parsed.data.password, link.passwordHash))) {
      return fail("That password isn’t right.", { password: "That password isn’t right" });
    }
    await grantAccess(link.id, { pw: link.passwordFingerprint });
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

const identifySchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email("Enter an email like name@fund.com").max(254, "Use a shorter email")),
});

export async function identifyDeckViewerAction(slug: string, input: z.input<typeof identifySchema>): Promise<ActionResult> {
  try {
    const parsed = identifySchema.safeParse(input);
    if (!parsed.success) return fail("Enter your email.", zodFieldErrors(parsed.error));
    const link = await activeLink(slug);
    if (!link) return fail(UNAVAILABLE);
    if (link.passwordFingerprint) {
      const claims = await readAccessClaims(link.id);
      if (claims?.pw !== link.passwordFingerprint) return fail("Enter the password first.");
    }
    await grantAccess(link.id, { email: parsed.data.email });
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
