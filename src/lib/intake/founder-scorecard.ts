import "server-only";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { workspaces } from "@/db/schema";
import type { OrderRow } from "@/lib/evaluate/orders";
import { shareWithRecipient } from "@/lib/evaluate/shared-reports";
import { env } from "@/lib/env";
import { absoluteUrl } from "@/lib/http";
import { enqueueJob } from "@/lib/jobs/queue";
import type { ApplicationRow } from "./applications";
import { loadPitchForm } from "./forms";

/**
 * Founders who applied through a pitch form with "Share the deck scorecard with the founder"
 * on get their scorecard: once the Pro scorecard is ready, a shared report link is made in
 * the investor's workspace (labelled with the founder's email) and emailed to the founder.
 * One link and one email per scorecard, however often the draft job reports it. The link
 * shows the scorecard alone, labelled as AI only: never the fit score, notes or triage status.
 */

/** Only applications through the form: its consent text is what told the founder to expect it. */
export async function shareScorecardWithFounder(application: ApplicationRow, order: OrderRow): Promise<void> {
  if (application.channel !== "form") return;
  const form = await loadPitchForm(application.workspaceId);
  if (!form?.shareScorecardWithFounder) return;
  const [investor] = await getDb()
    .select({ name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.id, application.workspaceId))
    .limit(1);
  if (!investor) return;

  await shareWithRecipient(order, application.founderEmail, async (tx, share) => {
    const text = [
      `Hi ${application.founderName},`,
      "",
      `${investor.name} shares the scorecard RoundPath made of the deck you sent with your application for ${application.companyName}.`,
      "Claude read the deck and scored it against the RoundPath rubric. No RoundPath reviewer has checked it, so read it as an AI opinion on your material.",
      "",
      "Open your scorecard:",
      absoluteUrl(`/r/${share.slug}`, env.APP_URL),
      "",
      `The link is private to you. ${investor.name} decides on your application separately and replies by email.`,
    ].join("\n");
    await enqueueJob(
      "email.send",
      { to: application.founderEmail, subject: `Your deck scorecard from ${investor.name}`, text },
      { dedupeKey: `intake.founder_scorecard:${share.id}`, tx },
    );
  });
}
