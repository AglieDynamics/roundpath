"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { investors } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { addToShortlist, removeFromShortlist } from "@/lib/directory/shortlist";
import { investorIdSchema } from "@/lib/directory/types";
import { getViewer } from "@/lib/directory/viewer";
import { matchInputSchema } from "@/lib/match/params";
import { getMatchProfile, pipelineCandidates } from "@/lib/match/server";
import { addDirectoryInvestorsToPipeline, currentRound } from "@/lib/raise/add-investors";
import { authorizeWorkspace } from "@/lib/session";

const setShortlistedSchema = z.object({ investorId: investorIdSchema, saved: z.boolean() });

/** Saves an investor to, or removes one from, the signed-in person's shortlist. */
export async function setShortlistedAction(input: { investorId: string; saved: boolean }): Promise<ActionResult<{ saved: boolean }>> {
  try {
    const viewer = await getViewer();
    if (!viewer) return fail("Sign in to keep a shortlist.");
    const parsed = setShortlistedSchema.safeParse(input);
    if (!parsed.success) return fail("Choose an investor from the directory.", zodFieldErrors(parsed.error));
    const { investorId: id, saved } = parsed.data;

    if (!saved) {
      await removeFromShortlist(viewer.user.id, id);
      refresh();
      return ok({ saved: false });
    }

    const [listed] = await getDb()
      .select({ id: investors.id })
      .from(investors)
      .where(and(eq(investors.id, id), eq(investors.optedOut, false)))
      .limit(1);
    if (!listed) return fail("This investor is no longer in the directory.");

    const limit = viewer.limits.shortlist;
    const result = await addToShortlist(viewer.user.id, id, limit);
    if (result.full) {
      return fail(`Your shortlist holds up to ${limit} investors. Remove one to save another.`);
    }
    refresh();
    return ok({ saved: true });
  } catch (error) {
    return toActionError(error);
  }
}

const addToPipelineSchema = z.object({
  slug: z.string().min(1).max(80),
  investorIds: z.array(investorIdSchema).min(1, "Choose at least one investor.").max(100),
  /** The Match input the investors were found with; null scores against the saved profile. */
  match: matchInputSchema.nullable(),
});

export type AddToPipelineInput = z.input<typeof addToPipelineSchema>;
export type AddToPipelineResult = { added: number; skipped: number; workspaceName: string };

/**
 * Adds directory investors to the Target column of a founder workspace's current round,
 * with their Match score and reasons.
 */
export async function addToPipelineAction(input: AddToPipelineInput): Promise<ActionResult<AddToPipelineResult>> {
  try {
    const parsed = addToPipelineSchema.safeParse(input);
    if (!parsed.success) return fail("Choose investors and a workspace to add them to.", zodFieldErrors(parsed.error));
    const { slug, investorIds, match } = parsed.data;

    const ctx = await authorizeWorkspace(slug, { feature: "raise_crm" });
    if (ctx.workspace.kind !== "founder") return fail("Only founder workspaces have an investor pipeline.");
    if (!(await currentRound(ctx.workspace.id))) {
      return fail(`${ctx.workspace.name} has no open round. Start a round in the workspace, then add investors.`);
    }

    const candidates = await pipelineCandidates(investorIds, match ?? (await getMatchProfile(ctx.user.id)));
    if (candidates.length === 0) return fail("These investors are no longer in the directory.");

    const { added, skipped } = await addDirectoryInvestorsToPipeline(ctx, candidates);
    refresh();
    return ok({ added, skipped, workspaceName: ctx.workspace.name });
  } catch (error) {
    return toActionError(error);
  }
}
