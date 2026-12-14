import { NextResponse } from "next/server";
import { safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";
import { runDueJobs } from "@/lib/jobs/runner";
import { enqueueSlaCheck } from "@/lib/review/jobs";

/**
 * Vercel Cron entry point. Vercel sends `Authorization: Bearer $CRON_SECRET`. Each run also
 * queues the Premium SLA check, which alerts review leads once per order and state.
 */
export async function GET(request: Request) {
  const auth = request.headers.get("authorization") ?? "";
  if (!safeEqual(auth, `Bearer ${env.CRON_SECRET}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  await enqueueSlaCheck();
  return NextResponse.json(await runDueJobs());
}
