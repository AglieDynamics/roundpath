"use server";

import { and, eq, inArray } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { cashFlows, positions, vehicles } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { isoDate } from "@/lib/format";
import { LEDGER_KINDS, linksToPosition } from "@/lib/portfolio/cash-flows-rules";
import { cashFlowInputSchema, type CashFlowInput } from "@/lib/portfolio/positions-input";
import { authorizeWorkspace } from "@/lib/session";

const FEATURE = { feature: "portfolio" } as const;
const CHECK_FIELDS = "Check the highlighted fields.";
const FLOW_GONE = "That ledger entry was not found. Reload the page and try again.";

/** The vehicle and position an entry points at must both be the workspace's, and the position in that vehicle. */
async function validateTargets(workspaceId: string, input: CashFlowInput): Promise<Record<string, string> | null> {
  const db = getDb();
  const [vehicle] = await db
    .select({ id: vehicles.id })
    .from(vehicles)
    .where(and(eq(vehicles.id, input.vehicleId), eq(vehicles.workspaceId, workspaceId)))
    .limit(1);
  if (!vehicle) return { vehicleId: "Pick one of your vehicles" };
  if (input.positionId == null) return null;
  if (!linksToPosition(input.kind)) return { positionId: "Only investments and proceeds link to a position" };
  const [position] = await db
    .select({ id: positions.id })
    .from(positions)
    .where(and(eq(positions.id, input.positionId), eq(positions.workspaceId, workspaceId), eq(positions.vehicleId, input.vehicleId)))
    .limit(1);
  return position ? null : { positionId: "Pick a position held in this vehicle" };
}

export async function createCashFlowAction(
  slug: string,
  input: z.input<ReturnType<typeof cashFlowInputSchema>>,
): Promise<ActionResult<{ cashFlowId: string }>> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = cashFlowInputSchema(isoDate(new Date())).safeParse(input);
    if (!parsed.success) return fail(CHECK_FIELDS, zodFieldErrors(parsed.error));
    const workspaceId = ctx.workspace.id;
    const targetErrors = await validateTargets(workspaceId, parsed.data);
    if (targetErrors) return fail(CHECK_FIELDS, targetErrors);

    const created = await getDb().transaction(async (tx) => {
      const [row] = await tx
        .insert(cashFlows)
        .values({ workspaceId, ...parsed.data, status: "settled", createdBy: ctx.user.id })
        .returning({ id: cashFlows.id });
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "cash_flow.create",
          targetType: "cash_flow",
          targetId: row!.id,
          meta: { vehicleId: parsed.data.vehicleId, kind: parsed.data.kind, amount: parsed.data.amount, flowDate: parsed.data.flowDate },
        },
        tx,
      );
      return row!;
    });

    refresh();
    return ok({ cashFlowId: created.id });
  } catch (error) {
    return toActionError(error);
  }
}

export async function updateCashFlowAction(
  slug: string,
  cashFlowId: string,
  input: z.input<ReturnType<typeof cashFlowInputSchema>>,
): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(cashFlowId);
    if (!id.success) return fail(FLOW_GONE);
    const parsed = cashFlowInputSchema(isoDate(new Date())).safeParse(input);
    if (!parsed.success) return fail(CHECK_FIELDS, zodFieldErrors(parsed.error));
    const workspaceId = ctx.workspace.id;
    const targetErrors = await validateTargets(workspaceId, parsed.data);
    if (targetErrors) return fail(CHECK_FIELDS, targetErrors);

    const updated = await getDb().transaction(async (tx) => {
      // Only vehicle-level kinds are edited here; LP calls and distributions belong to LP reporting.
      const [row] = await tx
        .update(cashFlows)
        .set(parsed.data)
        .where(and(eq(cashFlows.id, id.data), eq(cashFlows.workspaceId, workspaceId), inArray(cashFlows.kind, LEDGER_KINDS)))
        .returning({ id: cashFlows.id });
      if (!row) return null;
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "cash_flow.update",
          targetType: "cash_flow",
          targetId: row.id,
          meta: { kind: parsed.data.kind, amount: parsed.data.amount, flowDate: parsed.data.flowDate },
        },
        tx,
      );
      return row;
    });
    if (!updated) return fail(FLOW_GONE);

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteCashFlowAction(slug: string, cashFlowId: string): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(cashFlowId);
    if (!id.success) return fail(FLOW_GONE);
    const workspaceId = ctx.workspace.id;

    const deleted = await getDb().transaction(async (tx) => {
      const [row] = await tx
        .delete(cashFlows)
        .where(and(eq(cashFlows.id, id.data), eq(cashFlows.workspaceId, workspaceId), inArray(cashFlows.kind, LEDGER_KINDS)))
        .returning({ id: cashFlows.id, kind: cashFlows.kind, amount: cashFlows.amount, flowDate: cashFlows.flowDate });
      if (!row) return null;
      await recordAudit(
        {
          workspaceId,
          actorType: "user",
          actorId: ctx.user.id,
          action: "cash_flow.delete",
          targetType: "cash_flow",
          targetId: row.id,
          meta: { kind: row.kind, amount: row.amount, flowDate: row.flowDate },
        },
        tx,
      );
      return row;
    });
    if (!deleted) return fail(FLOW_GONE);

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
