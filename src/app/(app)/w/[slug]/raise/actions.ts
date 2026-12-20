"use server";

import { and, asc, eq, ilike, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { companies, investors, raiseInvestors, rounds } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { addDirectoryInvestorsToPipeline, currentRound } from "@/lib/raise/add-investors";
import {
  escapeLikePattern,
  optionalAmount,
  optionalDay,
  optionalEmail,
  optionalText,
  optionalWebsite,
  requiredText,
} from "@/lib/raise/input";
import { moveRaiseInvestor } from "@/lib/raise/stage-change";
import { authorizeWorkspace } from "@/lib/session";
import { CURRENCIES, RAISE_STAGES } from "@/lib/taxonomy";

const FEATURE = { feature: "raise_crm" } as const;
const NO_ROUND = "Set up your round first.";

const roundSchema = z.object({
  name: requiredText(80, "Name the round, e.g. Seed round"),
  targetAmount: optionalAmount,
  currency: z.enum(CURRENCIES, "Pick a currency"),
  targetClose: optionalDay,
});

/** Saves the current round's name, target, currency and close date, or starts a round if none is open. */
export async function saveRoundAction(slug: string, formData: FormData): Promise<ActionResult> {
  const parsed = roundSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    if (ctx.workspace.kind !== "founder") return fail("Only company workspaces have a round.");
    const db = getDb();
    const round = await currentRound(ctx.workspace.id);
    let roundId: string;
    if (round) {
      await db.update(rounds).set(parsed.data).where(and(eq(rounds.id, round.id), eq(rounds.workspaceId, ctx.workspace.id)));
      roundId = round.id;
    } else {
      const [company] = await db
        .select({ stage: companies.stage })
        .from(companies)
        .where(eq(companies.workspaceId, ctx.workspace.id))
        .limit(1);
      const [created] = await db
        .insert(rounds)
        .values({ workspaceId: ctx.workspace.id, stage: company?.stage ?? "seed", ...parsed.data })
        .returning({ id: rounds.id });
      roundId = created!.id;
    }
    await recordAudit({
      workspaceId: ctx.workspace.id,
      actorType: "user",
      actorId: ctx.user.id,
      action: round ? "round.update" : "round.create",
      targetType: "round",
      targetId: roundId,
    });
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

const moveSchema = z.object({
  id: z.uuid(),
  stage: z.enum(RAISE_STAGES),
  /** Place among the other cards in the destination column; null appends. */
  index: z.int().min(0).max(10_000).nullable(),
});

/** Moves an investor to a stage (and a place in that column) on the board. */
export async function moveInvestorAction(slug: string, input: z.input<typeof moveSchema>): Promise<ActionResult> {
  const parsed = moveSchema.safeParse(input);
  if (!parsed.success) return fail("That move isn’t valid. Reload the page and try again.");
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const moved = await moveRaiseInvestor(ctx, { id: parsed.data.id, to: parsed.data.stage, index: parsed.data.index });
    if (!moved) return fail("This investor is no longer on your board. Reload the page.");
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

const directoryIds = z.array(z.string().trim().min(1).max(40)).min(1, "Pick at least one investor").max(100);

/** Adds directory investors (from the shortlist or a directory search) to the Target column. */
export async function addDirectoryInvestorsAction(
  slug: string,
  investorIds: string[],
): Promise<ActionResult<{ added: number; skipped: number }>> {
  const parsed = directoryIds.safeParse(investorIds);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Pick at least one investor");
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    if (ctx.workspace.kind !== "founder" || !(await currentRound(ctx.workspace.id))) return fail(NO_ROUND);
    const result = await addDirectoryInvestorsToPipeline(
      ctx,
      parsed.data.map((investorId) => ({ investorId, matchScore: null, matchReasons: [] })),
    );
    refresh();
    return ok(result);
  } catch (error) {
    return toActionError(error);
  }
}

export type DirectoryResult = { id: string; name: string; type: string; location: string | null; onBoard: boolean };

const searchSchema = z.string().trim().min(2, "Type at least two letters").max(80);
const SEARCH_LIMIT = 20;

/** Searches the investor directory by name, marking investors already on the board. */
export async function searchDirectoryAction(slug: string, query: string): Promise<ActionResult<DirectoryResult[]>> {
  const parsed = searchSchema.safeParse(query);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Type at least two letters");
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const round = await currentRound(ctx.workspace.id);
    if (!round) return fail(NO_ROUND);
    const term = escapeLikePattern(parsed.data);
    const results = await getDb()
      .select({
        id: investors.id,
        name: investors.name,
        type: investors.type,
        location: investors.location,
        onBoard: sql<boolean>`${raiseInvestors.id} is not null`,
      })
      .from(investors)
      .leftJoin(raiseInvestors, and(eq(raiseInvestors.roundId, round.id), eq(raiseInvestors.investorId, investors.id)))
      .where(and(ilike(investors.name, `%${term}%`), eq(investors.inactive, false), eq(investors.optedOut, false)))
      .orderBy(sql`case when ${investors.name} ilike ${`${term}%`} then 0 else 1 end`, asc(investors.name))
      .limit(SEARCH_LIMIT);
    return ok(results);
  } catch (error) {
    return toActionError(error);
  }
}

const manualSchema = z.object({
  name: requiredText(120, "Add the investor’s name"),
  investorType: optionalText(60),
  website: optionalWebsite,
  contactName: optionalText(120),
  contactEmail: optionalEmail,
  warmIntroPath: optionalText(300),
  amountTargeted: optionalAmount,
});

/** Adds an investor that isn't in the directory, by name, to the Target column. */
export async function addManualInvestorAction(slug: string, formData: FormData): Promise<ActionResult<{ id: string }>> {
  const parsed = manualSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const round = ctx.workspace.kind === "founder" ? await currentRound(ctx.workspace.id) : null;
    if (!round) return fail(NO_ROUND);
    const db = getDb();
    const [{ maxPosition } = { maxPosition: 0 }] = await db
      .select({ maxPosition: sql<number>`coalesce(max(${raiseInvestors.position}), 0)::int` })
      .from(raiseInvestors)
      .where(and(eq(raiseInvestors.roundId, round.id), eq(raiseInvestors.stage, "target")));
    const [created] = await db
      .insert(raiseInvestors)
      .values({ workspaceId: ctx.workspace.id, roundId: round.id, stage: "target", position: maxPosition + 1, ...parsed.data })
      .returning({ id: raiseInvestors.id });
    await recordAudit({
      workspaceId: ctx.workspace.id,
      actorType: "user",
      actorId: ctx.user.id,
      action: "raise_investor.add",
      targetType: "raise_investor",
      targetId: created!.id,
      meta: { manual: true, roundId: round.id },
    });
    refresh();
    return ok({ id: created!.id });
  } catch (error) {
    return toActionError(error);
  }
}
