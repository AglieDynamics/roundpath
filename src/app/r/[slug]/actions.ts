"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { fail, ok, toActionError, type ActionResult } from "@/lib/action-result";
import { randomToken } from "@/lib/crypto";
import { findLiveShare, recordShareView, shareVisitorId } from "@/lib/evaluate/shared-reports";
import { clientIp } from "@/lib/http";
import { consumeAttempt, readVisitorToken, setVisitorToken } from "@/lib/raise/links";

/** Opens counted per link and address per hour; more are ignored rather than logged. */
const VIEWS_PER_HOUR = 60;
const UNAVAILABLE = "This link doesn’t work.";

/**
 * Logs a view of a shared report: no session, the link slug is the capability. The browser
 * gets a random visitor cookie (shared with tracked deck links), stored per link as an HMAC
 * so one browser can't be followed across founders' links. Turned-off links log nothing.
 */
export async function recordReportViewAction(slug: string): Promise<ActionResult> {
  try {
    const parsed = z.string().max(64).safeParse(slug);
    if (!parsed.success) return fail(UNAVAILABLE);
    const share = await findLiveShare(parsed.data);
    if (!share) return fail(UNAVAILABLE);

    const h = await headers();
    const ip = clientIp(h);
    if (!(await consumeAttempt(`shared_report.view:${share.id}:${ip ?? "unknown"}`, VIEWS_PER_HOUR, 3_600_000))) return ok(null);

    let token = await readVisitorToken();
    if (!token) {
      token = randomToken(16);
      await setVisitorToken(token);
    }
    await recordShareView(share, { visitorId: shareVisitorId(share.id, token), ip, userAgent: h.get("user-agent") });
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
