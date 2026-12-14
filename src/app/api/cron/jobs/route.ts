import { NextResponse } from "next/server";
import { safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";
import { enqueueMailSyncAll } from "@/lib/integrations/mail/sync-queue";
import { runDueJobs } from "@/lib/jobs/runner";
import { enqueueOutcomeRollup } from "@/lib/outcomes/jobs";
import { enqueueSlaCheck } from "@/lib/review/jobs";

/**
 * Job runner entry point (Vercel Cron or the GitHub Actions workflow), called with
 * `Authorization: Bearer $CRON_SECRET`. Each run also queues the recurring work: the Premium
 * SLA check, the mailbox sync and the outcomes rollup; each is deduplicated while queued.
 */
export async function GET(request: Request) {
  const auth = request.headers.get("authorization") ?? "";
  if (!safeEqual(auth, `Bearer ${env.CRON_SECRET}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  await Promise.all([enqueueSlaCheck(), enqueueMailSyncAll(), enqueueOutcomeRollup()]);
  return NextResponse.json(await runDueJobs());
}
