"use server";

import { and, eq, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb, type Tx } from "@/db";
import { cashFlows, lpCommitments, lpReports, lps, vehicles } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult, type FieldErrors } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { date, isoDate, moneyExact } from "@/lib/format";
import { LP_FLOW_KINDS, PENDING_STATUS, callableAmount } from "@/lib/lp/capital-account";
import { newInviteToken, sendFlowNotice, sendPortalInvite } from "@/lib/lp/emails";
import { commitmentInputSchema, flowInputSchema, lpInputSchema, settleInputSchema } from "@/lib/lp/input";
import { findLpFlow } from "@/lib/lp/lps";
import { LP_FLOW_LABEL } from "@/lib/lp/rules";
import { authorizeWorkspace, type WorkspaceContext } from "@/lib/session";

const FEATURE = { feature: "lp_reporting" } as const;
const CHECK_FIELDS = "Check the highlighted fields.";
const LP_GONE = "That LP was not found. Reload the page and try again.";
const FLOW_GONE = "That call or distribution was not found. Reload the page and try again.";
const COMMITMENT_GONE = "That commitment was not found. Reload the page and try again.";

function audit(ctx: WorkspaceContext, action: string, targetType: string, targetId: string, meta: Record<string, unknown>, tx?: Tx) {
  return recordAudit({ workspaceId: ctx.workspace.id, actorType: "user", actorId: ctx.user.id, action, targetType, targetId, meta }, tx);
}

async function emailTaken(workspaceId: string, email: string, exceptLpId?: string): Promise<boolean> {
  const [row] = await getDb()
    .select({ id: lps.id })
    .from(lps)
    .where(and(eq(lps.workspaceId, workspaceId), eq(lps.email, email), exceptLpId ? ne(lps.id, exceptLpId) : undefined))
    .limit(1);
  return row != null;
}

// ---------- LPs ----------

export async function createLpAction(slug: string, input: z.input<typeof lpInputSchema>): Promise<ActionResult<{ lpId: string }>> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = lpInputSchema.safeParse(input);
    if (!parsed.success) return fail(CHECK_FIELDS, zodFieldErrors(parsed.error));
    const workspaceId = ctx.workspace.id;
    if (await emailTaken(workspaceId, parsed.data.email)) {
      return fail(CHECK_FIELDS, { email: "Another LP already uses this email address" });
    }

    const created = await getDb().transaction(async (tx) => {
      const [row] = await tx
        .insert(lps)
        .values({ workspaceId, ...parsed.data })
        .onConflictDoNothing({ target: [lps.workspaceId, lps.email] })
        .returning({ id: lps.id });
      if (!row) return null;
      await audit(ctx, "lp.create", "lp", row.id, { kind: parsed.data.kind }, tx);
      return row;
    });
    if (!created) return fail(CHECK_FIELDS, { email: "Another LP already uses this email address" });

    refresh();
    return ok({ lpId: created.id });
  } catch (error) {
    return toActionError(error);
  }
}

export async function updateLpAction(slug: string, lpId: string, input: z.input<typeof lpInputSchema>): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(lpId);
    if (!id.success) return fail(LP_GONE);
    const parsed = lpInputSchema.safeParse(input);
    if (!parsed.success) return fail(CHECK_FIELDS, zodFieldErrors(parsed.error));
    const workspaceId = ctx.workspace.id;
    if (await emailTaken(workspaceId, parsed.data.email, id.data)) {
      return fail(CHECK_FIELDS, { email: "Another LP already uses this email address" });
    }

    const updated = await getDb().transaction(async (tx) => {
      const [before] = await tx
        .select({ email: lps.email, userId: lps.userId, inviteTokenHash: lps.inviteTokenHash })
        .from(lps)
        .where(and(eq(lps.id, id.data), eq(lps.workspaceId, workspaceId)))
        .for("update");
      if (!before) return false;
      const emailChanged = before.email !== parsed.data.email;
      // Portal access and any open invite belong to the old address: the new one has to be invited.
      const resetAccess = emailChanged ? { userId: null, inviteTokenHash: null, invitedAt: null } : {};
      await tx
        .update(lps)
        .set({ ...parsed.data, ...resetAccess })
        .where(and(eq(lps.id, id.data), eq(lps.workspaceId, workspaceId)));
      await audit(ctx, "lp.update", "lp", id.data, { emailChanged, kind: parsed.data.kind }, tx);
      if (emailChanged) {
        await audit(
          ctx,
          "lp.portal_access_reset",
          "lp",
          id.data,
          { oldEmail: before.email, newEmail: parsed.data.email, hadPortalAccess: before.userId != null, hadInvite: before.inviteTokenHash != null },
          tx,
        );
      }
      return true;
    });
    if (!updated) return fail(LP_GONE);

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteLpAction(slug: string, lpId: string): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(lpId);
    if (!id.success) return fail(LP_GONE);
    const workspaceId = ctx.workspace.id;

    const result = await getDb().transaction(async (tx): Promise<ActionResult> => {
      const [lp] = await tx
        .select({ id: lps.id, name: lps.name })
        .from(lps)
        .where(and(eq(lps.id, id.data), eq(lps.workspaceId, workspaceId)))
        .for("update");
      if (!lp) return fail(LP_GONE);
      const [history] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(cashFlows)
        .where(and(eq(cashFlows.workspaceId, workspaceId), eq(cashFlows.lpId, lp.id)));
      const [reports] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(lpReports)
        .where(and(eq(lpReports.workspaceId, workspaceId), eq(lpReports.lpId, lp.id)));
      if ((history?.n ?? 0) > 0 || (reports?.n ?? 0) > 0) {
        return fail(`${lp.name} has calls, distributions or statements on record, so they stay in the list to keep that history intact.`);
      }
      await tx.delete(lps).where(and(eq(lps.id, lp.id), eq(lps.workspaceId, workspaceId)));
      await audit(ctx, "lp.delete", "lp", lp.id, { name: lp.name }, tx);
      return ok(null);
    });
    if (!result.ok) return result;

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

// ---------- commitments ----------

/** Calls recorded for each LP in a vehicle, outstanding or received. */
async function calledByLp(tx: Tx, workspaceId: string, vehicleId: string, lpIds: string[]): Promise<Map<string, number>> {
  if (lpIds.length === 0) return new Map();
  const rows = await tx
    .select({ lpId: cashFlows.lpId, total: sql<number>`coalesce(sum(${cashFlows.amount}), 0)::float8` })
    .from(cashFlows)
    .where(
      and(
        eq(cashFlows.workspaceId, workspaceId),
        eq(cashFlows.vehicleId, vehicleId),
        eq(cashFlows.kind, "capital_call"),
        ne(cashFlows.status, "scheduled"),
        inArray(cashFlows.lpId, lpIds),
      ),
    )
    .groupBy(cashFlows.lpId);
  return new Map(rows.flatMap((r) => (r.lpId ? [[r.lpId, r.total] as const] : [])));
}

export async function addCommitmentAction(
  slug: string,
  lpId: string,
  input: z.input<ReturnType<typeof commitmentInputSchema>>,
): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(lpId);
    if (!id.success) return fail(LP_GONE);
    const parsed = commitmentInputSchema(isoDate(new Date())).safeParse(input);
    if (!parsed.success) return fail(CHECK_FIELDS, zodFieldErrors(parsed.error));
    const workspaceId = ctx.workspace.id;
    const db = getDb();
    const [[lp], [vehicle]] = await Promise.all([
      db.select({ id: lps.id }).from(lps).where(and(eq(lps.id, id.data), eq(lps.workspaceId, workspaceId))).limit(1),
      db
        .select({ id: vehicles.id })
        .from(vehicles)
        .where(and(eq(vehicles.id, parsed.data.vehicleId), eq(vehicles.workspaceId, workspaceId)))
        .limit(1),
    ]);
    if (!lp) return fail(LP_GONE);
    if (!vehicle) return fail(CHECK_FIELDS, { vehicleId: "Pick one of your vehicles" });

    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(lpCommitments)
        .values({ lpId: lp.id, ...parsed.data })
        .onConflictDoNothing({ target: [lpCommitments.lpId, lpCommitments.vehicleId] })
        .returning({ id: lpCommitments.id });
      if (!row) return null;
      await audit(ctx, "lp_commitment.create", "lp_commitment", row.id, { lpId: lp.id, ...parsed.data }, tx);
      return row;
    });
    if (!created) return fail(CHECK_FIELDS, { vehicleId: "This LP already has a commitment to this vehicle. Edit that one instead." });

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

const commitmentUpdateSchema = (today: string) => commitmentInputSchema(today).omit({ vehicleId: true });

export async function updateCommitmentAction(
  slug: string,
  commitmentId: string,
  input: z.input<ReturnType<typeof commitmentUpdateSchema>>,
): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(commitmentId);
    if (!id.success) return fail(COMMITMENT_GONE);
    const parsed = commitmentUpdateSchema(isoDate(new Date())).safeParse(input);
    if (!parsed.success) return fail(CHECK_FIELDS, zodFieldErrors(parsed.error));
    const workspaceId = ctx.workspace.id;

    const result = await getDb().transaction(async (tx): Promise<ActionResult> => {
      const [commitment] = await tx
        .select({ id: lpCommitments.id, lpId: lpCommitments.lpId, vehicleId: lpCommitments.vehicleId, currency: vehicles.currency })
        .from(lpCommitments)
        .innerJoin(lps, and(eq(lps.id, lpCommitments.lpId), eq(lps.workspaceId, workspaceId)))
        .innerJoin(vehicles, and(eq(vehicles.id, lpCommitments.vehicleId), eq(vehicles.workspaceId, workspaceId)))
        .where(eq(lpCommitments.id, id.data))
        .for("update", { of: lpCommitments });
      if (!commitment) return fail(COMMITMENT_GONE);
      const called = (await calledByLp(tx, workspaceId, commitment.vehicleId, [commitment.lpId])).get(commitment.lpId) ?? 0;
      if (parsed.data.amount < called) {
        return fail(CHECK_FIELDS, {
          amount: `${moneyExact(called, commitment.currency)} has already been called from this LP, so the commitment can’t be lower`,
        });
      }
      await tx.update(lpCommitments).set(parsed.data).where(eq(lpCommitments.id, commitment.id));
      await audit(ctx, "lp_commitment.update", "lp_commitment", commitment.id, { lpId: commitment.lpId, ...parsed.data }, tx);
      return ok(null);
    });
    if (!result.ok) return result;

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteCommitmentAction(slug: string, commitmentId: string): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(commitmentId);
    if (!id.success) return fail(COMMITMENT_GONE);
    const workspaceId = ctx.workspace.id;

    const result = await getDb().transaction(async (tx): Promise<ActionResult> => {
      const [commitment] = await tx
        .select({ id: lpCommitments.id, lpId: lpCommitments.lpId, vehicleId: lpCommitments.vehicleId })
        .from(lpCommitments)
        .innerJoin(lps, and(eq(lps.id, lpCommitments.lpId), eq(lps.workspaceId, workspaceId)))
        .where(eq(lpCommitments.id, id.data))
        .for("update", { of: lpCommitments });
      if (!commitment) return fail(COMMITMENT_GONE);
      const [flows] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(cashFlows)
        .where(and(eq(cashFlows.workspaceId, workspaceId), eq(cashFlows.lpId, commitment.lpId), eq(cashFlows.vehicleId, commitment.vehicleId)));
      if ((flows?.n ?? 0) > 0) {
        return fail("This LP has calls or distributions in this vehicle, so the commitment stays. Change the amount instead.");
      }
      await tx.delete(lpCommitments).where(eq(lpCommitments.id, commitment.id));
      await audit(ctx, "lp_commitment.delete", "lp_commitment", commitment.id, { lpId: commitment.lpId, vehicleId: commitment.vehicleId }, tx);
      return ok(null);
    });
    if (!result.ok) return result;

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

// ---------- portal access ----------

export async function invitePortalAction(slug: string, lpId: string): Promise<ActionResult<{ email: string }>> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(lpId);
    if (!id.success) return fail(LP_GONE);
    const workspaceId = ctx.workspace.id;
    const { token, hash } = newInviteToken();

    const invited = await getDb().transaction(async (tx): Promise<ActionResult<{ email: string; name: string; resend: boolean }>> => {
      const [lp] = await tx
        .select({ id: lps.id, name: lps.name, email: lps.email, userId: lps.userId, invitedAt: lps.invitedAt })
        .from(lps)
        .where(and(eq(lps.id, id.data), eq(lps.workspaceId, workspaceId)))
        .for("update");
      if (!lp) return fail(LP_GONE);
      if (lp.userId) return fail(`${lp.name} already has portal access.`);
      await tx.update(lps).set({ inviteTokenHash: hash, invitedAt: new Date() }).where(eq(lps.id, lp.id));
      const resend = lp.invitedAt != null;
      await audit(ctx, "lp.portal_invite", "lp", lp.id, { resend }, tx);
      return ok({ email: lp.email, name: lp.name, resend });
    });
    if (!invited.ok) return invited;

    await sendPortalInvite({
      email: invited.data.email,
      lpName: invited.data.name,
      managerName: ctx.workspace.name,
      senderName: ctx.user.name,
      token,
    });
    refresh();
    return ok({ email: invited.data.email });
  } catch (error) {
    return toActionError(error);
  }
}

export async function revokePortalAction(slug: string, lpId: string): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(lpId);
    if (!id.success) return fail(LP_GONE);
    const workspaceId = ctx.workspace.id;

    const revoked = await getDb().transaction(async (tx) => {
      const [row] = await tx
        .update(lps)
        .set({ userId: null, inviteTokenHash: null, invitedAt: null })
        .where(and(eq(lps.id, id.data), eq(lps.workspaceId, workspaceId), or(isNotNull(lps.userId), isNotNull(lps.inviteTokenHash))))
        .returning({ id: lps.id });
      if (!row) return false;
      await audit(ctx, "lp.portal_revoke", "lp", row.id, {}, tx);
      return true;
    });
    if (!revoked) return fail("This LP has no portal access or open invite to revoke.");

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

// ---------- calls and distributions ----------

type FlowFormInput = z.input<ReturnType<typeof flowInputSchema>>;

export async function recordFlowsAction(slug: string, input: FlowFormInput): Promise<ActionResult<{ count: number }>> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const now = new Date();
    const parsed = flowInputSchema(isoDate(now)).safeParse(input);
    if (!parsed.success) return fail(CHECK_FIELDS, zodFieldErrors(parsed.error));
    const data = parsed.data;
    const workspaceId = ctx.workspace.id;
    const lpIds = data.allocations.map((a) => a.lpId);

    const [vehicle] = await getDb()
      .select({ id: vehicles.id, name: vehicles.name, currency: vehicles.currency })
      .from(vehicles)
      .where(and(eq(vehicles.id, data.vehicleId), eq(vehicles.workspaceId, workspaceId)))
      .limit(1);
    if (!vehicle) return fail(CHECK_FIELDS, { vehicleId: "Pick one of your vehicles" });

    const sendNotices = data.sendNotices && !data.settled;
    const result = await getDb().transaction(async (tx) => {
      // Locks the commitments so two calls recorded at once can't take an LP past their commitment.
      const commitments = await tx
        .select({ lpId: lpCommitments.lpId, amount: lpCommitments.amount, name: lps.name, email: lps.email, userId: lps.userId })
        .from(lpCommitments)
        .innerJoin(lps, and(eq(lps.id, lpCommitments.lpId), eq(lps.workspaceId, workspaceId)))
        .where(and(eq(lpCommitments.vehicleId, vehicle.id), inArray(lpCommitments.lpId, lpIds)))
        .for("update", { of: lpCommitments });
      const byLp = new Map(commitments.map((c) => [c.lpId, c]));
      const fieldErrors: FieldErrors = {};
      const called = data.kind === "capital_call" ? await calledByLp(tx, workspaceId, vehicle.id, lpIds) : new Map<string, number>();
      input.allocations.forEach((raw, index) => {
        const allocation = data.allocations.find((a) => a.lpId === raw.lpId);
        if (!allocation) return;
        const commitment = byLp.get(allocation.lpId);
        if (!commitment) {
          fieldErrors[`allocations.${index}.amount`] = "This LP has no commitment to this vehicle";
          return;
        }
        if (data.kind === "capital_call") {
          const left = callableAmount({ commitment: commitment.amount, called: called.get(allocation.lpId) ?? 0 });
          if (allocation.amount > left) {
            fieldErrors[`allocations.${index}.amount`] = `Only ${moneyExact(left, vehicle.currency)} of this LP’s commitment is left to call`;
          }
        }
      });
      if (Object.keys(fieldErrors).length > 0) return { ok: false as const, fieldErrors };

      const rows = await tx
        .insert(cashFlows)
        .values(
          data.allocations.map((a) => ({
            workspaceId,
            vehicleId: vehicle.id,
            lpId: a.lpId,
            kind: data.kind,
            status: data.settled ? ("settled" as const) : PENDING_STATUS[data.kind],
            amount: a.amount,
            flowDate: data.flowDate,
            calledOn: data.kind === "capital_call" ? data.flowDate : null,
            dueDate: data.dueDate,
            note: data.note,
            noticeSentAt: sendNotices ? now : null,
            createdBy: ctx.user.id,
          })),
        )
        .returning({ id: cashFlows.id, lpId: cashFlows.lpId, amount: cashFlows.amount });
      await audit(
        ctx,
        "lp_flow.record",
        "vehicle",
        vehicle.id,
        {
          kind: data.kind,
          settled: data.settled,
          count: rows.length,
          total: rows.reduce((sum, r) => sum + r.amount, 0),
          flowDate: data.flowDate,
          dueDate: data.dueDate,
          noticesSent: sendNotices,
        },
        tx,
      );
      // Queued with the calls, so a notice exists exactly when its call does.
      if (sendNotices) {
        for (const row of rows) {
          const lp = byLp.get(row.lpId ?? "")!;
          await sendFlowNotice(
            {
              kind: data.kind,
              email: lp.email,
              lpName: lp.name,
              managerName: ctx.workspace.name,
              vehicleName: vehicle.name,
              currency: vehicle.currency,
              amount: row.amount,
              flowDate: data.flowDate,
              dueDate: data.dueDate,
              note: data.note,
              portal: lp.userId != null,
            },
            tx,
          );
        }
      }
      return { ok: true as const, count: rows.length };
    });
    if (!result.ok) return fail(CHECK_FIELDS, result.fieldErrors);

    refresh();
    return ok({ count: result.count });
  } catch (error) {
    return toActionError(error);
  }
}

const lpFlowScope = (workspaceId: string, flowId: string) =>
  and(eq(cashFlows.id, flowId), eq(cashFlows.workspaceId, workspaceId), isNotNull(cashFlows.lpId), inArray(cashFlows.kind, LP_FLOW_KINDS));

export async function settleFlowAction(
  slug: string,
  flowId: string,
  input: z.input<ReturnType<typeof settleInputSchema>>,
): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(flowId);
    if (!id.success) return fail(FLOW_GONE);
    const parsed = settleInputSchema(isoDate(new Date())).safeParse(input);
    if (!parsed.success) return fail(CHECK_FIELDS, zodFieldErrors(parsed.error));
    const workspaceId = ctx.workspace.id;

    const { settledOn } = parsed.data;
    const settled = await getDb().transaction(async (tx): Promise<ActionResult> => {
      const [flow] = await tx
        .select({ id: cashFlows.id, kind: cashFlows.kind, amount: cashFlows.amount, calledOn: cashFlows.calledOn, flowDate: cashFlows.flowDate })
        .from(cashFlows)
        .where(and(lpFlowScope(workspaceId, id.data), ne(cashFlows.status, "settled")))
        .for("update");
      if (!flow) return fail("That call or distribution was not found, or it’s already settled. Reload the page.");
      // The ledger date becomes the date received or paid; a call keeps its call date in calledOn.
      const callDate = flow.kind === "capital_call" ? (flow.calledOn ?? flow.flowDate) : null;
      if (callDate && settledOn < callDate) {
        return fail(CHECK_FIELDS, { settledOn: `Pick a date on or after the call date, ${date(callDate)}` });
      }
      await tx.update(cashFlows).set({ status: "settled", flowDate: settledOn, calledOn: callDate }).where(eq(cashFlows.id, flow.id));
      await audit(ctx, "lp_flow.settle", "cash_flow", flow.id, { kind: flow.kind, amount: flow.amount, settledOn, calledOn: callDate }, tx);
      return ok(null);
    });
    if (!settled.ok) return settled;

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

export async function sendNoticeAction(slug: string, flowId: string): Promise<ActionResult<{ email: string }>> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(flowId);
    if (!id.success) return fail(FLOW_GONE);
    const workspaceId = ctx.workspace.id;
    const flow = await findLpFlow(workspaceId, id.data);
    if (!flow) return fail(FLOW_GONE);
    if (flow.status === "settled") return fail(`This ${LP_FLOW_LABEL[flow.kind].toLowerCase()} is already settled, so there’s no notice to send.`);

    await sendFlowNotice({
      kind: flow.kind,
      email: flow.lpEmail,
      lpName: flow.lpName,
      managerName: ctx.workspace.name,
      vehicleName: flow.vehicleName,
      currency: flow.currency,
      amount: flow.amount,
      flowDate: flow.flowDate,
      dueDate: flow.dueDate,
      note: flow.note,
      portal: flow.lpUserId != null,
    });
    await getDb().transaction(async (tx) => {
      await tx.update(cashFlows).set({ noticeSentAt: new Date() }).where(lpFlowScope(workspaceId, flow.id));
      await audit(ctx, "lp_flow.notice", "cash_flow", flow.id, { kind: flow.kind, resend: flow.noticeSentAt != null }, tx);
    });

    refresh();
    return ok({ email: flow.lpEmail });
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteFlowAction(slug: string, flowId: string): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(flowId);
    if (!id.success) return fail(FLOW_GONE);
    const workspaceId = ctx.workspace.id;

    const deleted = await getDb().transaction(async (tx) => {
      const [row] = await tx
        .delete(cashFlows)
        .where(lpFlowScope(workspaceId, id.data))
        .returning({ id: cashFlows.id, kind: cashFlows.kind, lpId: cashFlows.lpId, amount: cashFlows.amount, status: cashFlows.status });
      if (!row) return null;
      await audit(ctx, "lp_flow.delete", "cash_flow", row.id, { kind: row.kind, lpId: row.lpId, amount: row.amount, status: row.status }, tx);
      return row;
    });
    if (!deleted) return fail(FLOW_GONE);

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
