import { NextResponse } from "next/server";
import { safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";
import { sweepStaleData } from "@/lib/jobs/maintenance";
import { runDueJobs } from "@/lib/jobs/runner";
import { enqueueSourcingDigests } from "@/lib/portfolio/sourcing-jobs";
import { enqueueUpdateReminders } from "@/lib/portfolio/updates-jobs";
import { enqueueTaskDigests } from "@/lib/raise/tasks-jobs";

/**
 * Daily Vercel Cron: queues the morning task digests, the weekly Sourcing digests
 * (deduplicated per ISO week) and founder update reminders (from the 5th, at most weekly),
 * runs whatever is due, and clears abandoned uploads and old rate-limit windows.
 * Vercel sends `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(request: Request) {
  const auth = request.headers.get("authorization") ?? "";
  if (!safeEqual(auth, `Bearer ${env.CRON_SECRET}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const digests = await enqueueTaskDigests();
  const sourcingDigests = await enqueueSourcingDigests();
  const updateReminders = await enqueueUpdateReminders();
  const jobs = await runDueJobs();
  const swept = await sweepStaleData();
  return NextResponse.json({ digests, sourcingDigests, updateReminders, ...jobs, ...swept });
}
