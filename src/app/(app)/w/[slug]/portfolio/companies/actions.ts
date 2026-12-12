"use server";

import { and, count, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { portfolioCompanies, positions } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { randomToken } from "@/lib/crypto";
import { updateLinkUrl } from "@/lib/portfolio/companies";
import { companyInputSchema } from "@/lib/portfolio/positions-input";
import { authorizeWorkspace } from "@/lib/session";

const FEATURE = { feature: "portfolio" } as const;
const CHECK_FIELDS = "Check the highlighted fields.";
const COMPANY_GONE = "That company was not found. Reload the page and try again.";

export async function createCompanyAction(
  slug: string,
  input: z.input<typeof companyInputSchema>,
): Promise<ActionResult<{ companyId: string; updateUrl: string }>> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = companyInputSchema.safeParse(input);
    if (!parsed.success) return fail(CHECK_FIELDS, zodFieldErrors(parsed.error));
    const workspaceId = ctx.workspace.id;
    const updateSlug = randomToken(16);

    const company = await getDb().transaction(async (tx) => {
      const [row] = await tx
        .insert(portfolioCompanies)
        .values({ workspaceId, ...parsed.data, updateSlug })
        .returning({ id: portfolioCompanies.id });
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "portfolio_company.create",
          targetType: "portfolio_company",
          targetId: row!.id,
          meta: { name: parsed.data.name },
        },
        tx,
      );
      return row!;
    });

    refresh();
    return ok({ companyId: company.id, updateUrl: updateLinkUrl(updateSlug) });
  } catch (error) {
    return toActionError(error);
  }
}

export async function updateCompanyAction(
  slug: string,
  companyId: string,
  input: z.input<typeof companyInputSchema>,
): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(companyId);
    if (!id.success) return fail(COMPANY_GONE);
    const parsed = companyInputSchema.safeParse(input);
    if (!parsed.success) return fail(CHECK_FIELDS, zodFieldErrors(parsed.error));
    const workspaceId = ctx.workspace.id;

    const updated = await getDb().transaction(async (tx) => {
      const [row] = await tx
        .update(portfolioCompanies)
        .set(parsed.data)
        .where(and(eq(portfolioCompanies.id, id.data), eq(portfolioCompanies.workspaceId, workspaceId)))
        .returning({ id: portfolioCompanies.id });
      if (!row) return null;
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "portfolio_company.update",
          targetType: "portfolio_company",
          targetId: row.id,
          meta: { name: parsed.data.name },
        },
        tx,
      );
      return row;
    });
    if (!updated) return fail(COMPANY_GONE);

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

/** Turns the founder update link on or off. A disabled link refuses updates and gets no reminders. */
export async function setUpdatesEnabledAction(slug: string, companyId: string, enabled: boolean): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const input = z.object({ companyId: z.uuid(), enabled: z.boolean() }).safeParse({ companyId, enabled });
    if (!input.success) return fail(COMPANY_GONE);
    const workspaceId = ctx.workspace.id;

    const updated = await getDb().transaction(async (tx) => {
      const [row] = await tx
        .update(portfolioCompanies)
        .set({ updatesEnabled: input.data.enabled })
        .where(and(eq(portfolioCompanies.id, input.data.companyId), eq(portfolioCompanies.workspaceId, workspaceId)))
        .returning({ id: portfolioCompanies.id });
      if (!row) return null;
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: input.data.enabled ? "portfolio_company.updates_enable" : "portfolio_company.updates_disable",
          targetType: "portfolio_company",
          targetId: row.id,
        },
        tx,
      );
      return row;
    });
    if (!updated) return fail(COMPANY_GONE);

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

/** Replaces the founder update link; the old one stops working at once. */
export async function regenerateUpdateLinkAction(slug: string, companyId: string): Promise<ActionResult<{ updateUrl: string }>> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(companyId);
    if (!id.success) return fail(COMPANY_GONE);
    const workspaceId = ctx.workspace.id;
    const updateSlug = randomToken(16);

    const updated = await getDb().transaction(async (tx) => {
      const [row] = await tx
        .update(portfolioCompanies)
        .set({ updateSlug })
        .where(and(eq(portfolioCompanies.id, id.data), eq(portfolioCompanies.workspaceId, workspaceId)))
        .returning({ id: portfolioCompanies.id });
      if (!row) return null;
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "portfolio_company.update_link_regenerate",
          targetType: "portfolio_company",
          targetId: row.id,
        },
        tx,
      );
      return row;
    });
    if (!updated) return fail(COMPANY_GONE);

    refresh();
    return ok({ updateUrl: updateLinkUrl(updateSlug) });
  } catch (error) {
    return toActionError(error);
  }
}

/** Removes a company added by mistake. Companies with positions stay: their history is part of the record. */
export async function deleteCompanyAction(slug: string, companyId: string): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(companyId);
    if (!id.success) return fail(COMPANY_GONE);
    const workspaceId = ctx.workspace.id;

    const outcome = await getDb().transaction(async (tx) => {
      const [company] = await tx
        .select({ id: portfolioCompanies.id, name: portfolioCompanies.name })
        .from(portfolioCompanies)
        .where(and(eq(portfolioCompanies.id, id.data), eq(portfolioCompanies.workspaceId, workspaceId)))
        .for("update");
      if (!company) return "missing" as const;
      const [held] = await tx.select({ n: count() }).from(positions).where(eq(positions.companyId, company.id));
      if ((held?.n ?? 0) > 0) return "has_positions" as const;
      await tx.delete(portfolioCompanies).where(eq(portfolioCompanies.id, company.id));
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "portfolio_company.delete",
          targetType: "portfolio_company",
          targetId: company.id,
          meta: { name: company.name },
        },
        tx,
      );
      return "deleted" as const;
    });
    if (outcome === "missing") return fail(COMPANY_GONE);
    if (outcome === "has_positions") return fail("This company has positions, so it stays on record.");

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
