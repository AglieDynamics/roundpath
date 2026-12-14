"use server";

import { and, eq, inArray, isNull } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { lpReports, reportTemplates } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { isoDate } from "@/lib/format";
import { generateInputSchema, templateInputSchema } from "@/lib/lp/input";
import { parsePeriod } from "@/lib/lp/periods";
import { generatePeriodReports, lockVehicleReports } from "@/lib/lp/reports";
import { queueReportSends } from "@/lib/lp/sends";
import { REPORT_KIND_LABEL } from "@/lib/lp/template";
import { authorizeWorkspace } from "@/lib/session";

const FEATURE = { feature: "lp_reporting" } as const;
const CHECK_FIELDS = "Check the highlighted fields.";
const REPORT_GONE = "That report was not found. Reload the page and try again.";
const reportIdsSchema = z.array(z.uuid()).min(1).max(500);
const sendOptionsSchema = z.object({ resend: z.boolean() });

export async function saveTemplateAction(slug: string, input: z.input<typeof templateInputSchema>): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = templateInputSchema.safeParse(input);
    if (!parsed.success) return fail(CHECK_FIELDS, zodFieldErrors(parsed.error));
    const workspaceId = ctx.workspace.id;

    await getDb().transaction(async (tx) => {
      const [row] = await tx
        .insert(reportTemplates)
        .values({ workspaceId, kind: parsed.data.kind, body: parsed.data.body, updatedBy: ctx.user.id })
        .onConflictDoUpdate({
          target: [reportTemplates.workspaceId, reportTemplates.kind],
          set: { body: parsed.data.body, updatedBy: ctx.user.id, updatedAt: new Date() },
        })
        .returning({ id: reportTemplates.id });
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "report_template.update",
          targetType: "report_template",
          targetId: row!.id,
          meta: { kind: parsed.data.kind, length: parsed.data.body.length },
        },
        tx,
      );
    });

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

export type GenerateSummary = { created: number; replaced: number; keptPublished: number };

export async function generateReportsAction(
  slug: string,
  input: z.input<ReturnType<typeof generateInputSchema>>,
): Promise<ActionResult<GenerateSummary>> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const today = isoDate(new Date());
    const parsed = generateInputSchema(today).safeParse(input);
    if (!parsed.success) return fail(CHECK_FIELDS, zodFieldErrors(parsed.error));
    const period = parsePeriod(parsed.data.period);
    if (!period) return fail(CHECK_FIELDS, { period: "Pick a quarter" });

    const outcome = await generatePeriodReports(ctx, parsed.data.vehicleId, period, today);
    if (!outcome.ok) {
      switch (outcome.reason) {
        case "no_vehicle":
          return fail(CHECK_FIELDS, { vehicleId: "Pick one of your vehicles" });
        case "no_lps":
          return fail("No LP had committed to this vehicle by the quarter’s as-of date. Add commitments on the LPs page, or pick a later quarter.");
        case "unknown_placeholders":
          return fail(
            `The ${REPORT_KIND_LABEL[outcome.kind].toLowerCase()} template uses placeholders that don’t exist: ${outcome.names.map((n) => `{{${n}}}`).join(", ")}. Fix the template, then generate again.`,
          );
      }
    }

    refresh();
    return ok({ created: outcome.created, replaced: outcome.replaced, keptPublished: outcome.keptPublished });
  } catch (error) {
    return toActionError(error);
  }
}

export async function publishReportsAction(slug: string, reportIds: string[]): Promise<ActionResult<{ published: number }>> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const ids = reportIdsSchema.safeParse(reportIds);
    if (!ids.success) return fail(REPORT_GONE);
    const workspaceId = ctx.workspace.id;

    const published = await getDb().transaction(async (tx) => {
      const targets = await tx
        .selectDistinct({ vehicleId: lpReports.vehicleId })
        .from(lpReports)
        .where(and(eq(lpReports.workspaceId, workspaceId), inArray(lpReports.id, ids.data)));
      // Waits for a generation of the same vehicles to finish, so a draft it replaces can't be published alongside its successor.
      await lockVehicleReports(tx, workspaceId, targets.map((t) => t.vehicleId));
      const rows = await tx
        .update(lpReports)
        .set({ publishedAt: new Date() })
        .where(and(eq(lpReports.workspaceId, workspaceId), inArray(lpReports.id, ids.data), isNull(lpReports.publishedAt)))
        .returning({ id: lpReports.id, kind: lpReports.kind, period: lpReports.period });
      for (const row of rows) {
        await recordAudit(
          {
            workspaceId,
            actorType: "user",
            actorId: ctx.user.id,
            action: "lp_report.publish",
            targetType: "lp_report",
            targetId: row.id,
            meta: { kind: row.kind, period: row.period },
          },
          tx,
        );
      }
      return rows.length;
    });
    if (published === 0) return fail("Nothing to publish: those reports are already published or were removed. Reload the page.");

    refresh();
    return ok({ published });
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteReportAction(slug: string, reportId: string): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(reportId);
    if (!id.success) return fail(REPORT_GONE);
    const workspaceId = ctx.workspace.id;

    const deleted = await getDb().transaction(async (tx) => {
      // Published reports are the archive LPs rely on: only drafts can be deleted.
      const [row] = await tx
        .delete(lpReports)
        .where(and(eq(lpReports.id, id.data), eq(lpReports.workspaceId, workspaceId), isNull(lpReports.publishedAt)))
        .returning({ id: lpReports.id, kind: lpReports.kind, period: lpReports.period });
      if (!row) return null;
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "lp_report.delete",
          targetType: "lp_report",
          targetId: row.id,
          meta: { kind: row.kind, period: row.period },
        },
        tx,
      );
      return row;
    });
    if (!deleted) return fail("Only drafts can be deleted, and this one was not found. Reload the page.");

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

export type SendResult = { recipients: number; invited: number; skipped: number };

/** Emails LPs their published reports. LPs who already received them are skipped unless `resend` is chosen. */
export async function sendReportsAction(
  slug: string,
  reportIds: string[],
  input: z.input<typeof sendOptionsSchema>,
): Promise<ActionResult<SendResult>> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const ids = reportIdsSchema.safeParse(reportIds);
    if (!ids.success) return fail(REPORT_GONE);
    const options = sendOptionsSchema.safeParse(input);
    if (!options.success) return fail("Choose whether to send again, then try once more.");

    const outcome = await queueReportSends(ctx, ids.data, options.data);
    if (!outcome.ok) {
      switch (outcome.reason) {
        case "not_found":
          return fail(REPORT_GONE);
        case "not_published":
          return fail("Publish the reports before sending them.");
        case "no_recipients":
          return fail("No LP receives these reports: the vehicle had no LP commitments by the quarter’s as-of date.");
        case "already_sent":
          return fail("Every LP already has these reports. To email them again, choose “Send again to LPs who already have them”.");
      }
    }

    refresh();
    return ok({ recipients: outcome.recipients, invited: outcome.invited, skipped: outcome.skipped });
  } catch (error) {
    return toActionError(error);
  }
}
