"use server";

import { and, count, eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb, type Tx } from "@/db";
import { cashFlows, marks, positions, vehicles } from "@/db/schema";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { canUse } from "@/lib/entitlements";
import { date, integer, isoDate } from "@/lib/format";
import { findCompany } from "@/lib/portfolio/companies";
import { CONVERSION_BASIS_LABEL, convertAtPricedRound, sharePrice } from "@/lib/portfolio/conversion";
import { needsFx, toVehicleCurrency } from "@/lib/portfolio/fx";
import {
  conversionInputSchema,
  exitInputSchema,
  fxFields,
  markInputSchema,
  positionInputSchema,
  vehicleInputSchema,
  writeOffInputSchema,
} from "@/lib/portfolio/positions-input";
import { countCountedPositions } from "@/lib/portfolio/positions";
import { INSTRUMENT_LABEL, isConvertible, positionLimitReached, type Instrument } from "@/lib/portfolio/positions-rules";
import { findVehicle } from "@/lib/portfolio/vehicles";
import { authorizeWorkspace, type WorkspaceContext } from "@/lib/session";
import { emitPositionMarked } from "@/lib/webhooks/portfolio-events";

const FEATURE = { feature: "portfolio" } as const;
const CHECK_FIELDS = "Check the highlighted fields.";
const POSITION_GONE = "That position was not found. Reload the page and try again.";

const today = () => isoDate(new Date());

/** Serialises writes that check a per-workspace count (vehicles, positions) inside one transaction. */
async function lockWorkspace(tx: Tx, scope: string, workspaceId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${scope}:${workspaceId}`}, 0))`);
}

function audit(ctx: WorkspaceContext, action: string, targetType: string, targetId: string, meta: Record<string, unknown>, tx: Tx) {
  return recordAudit(
    { workspaceId: ctx.workspace.id, actorType: "user", actorId: ctx.user.id, action, targetType, targetId, meta },
    tx,
  );
}

// ---------- vehicles ----------

const MULTI_VEHICLE = "Investor Pro includes one vehicle. Investor Fund adds more funds and vehicles.";

export async function createVehicleAction(
  slug: string,
  input: z.input<typeof vehicleInputSchema>,
): Promise<ActionResult<{ vehicleId: string }>> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = vehicleInputSchema.safeParse(input);
    if (!parsed.success) return fail(CHECK_FIELDS, zodFieldErrors(parsed.error));
    const workspaceId = ctx.workspace.id;
    const multi = canUse(ctx.access, "multi_vehicle");

    const created = await getDb().transaction(async (tx) => {
      await lockWorkspace(tx, "vehicles", workspaceId);
      const [{ n } = { n: 0 }] = await tx.select({ n: count() }).from(vehicles).where(eq(vehicles.workspaceId, workspaceId));
      if (n >= 1 && !multi) return null;
      const [row] = await tx.insert(vehicles).values({ workspaceId, ...parsed.data }).returning({ id: vehicles.id });
      await audit(ctx, "vehicle.create", "vehicle", row!.id, { name: parsed.data.name, currency: parsed.data.currency }, tx);
      return row!;
    });
    if (!created) return fail(MULTI_VEHICLE);

    refresh();
    return ok({ vehicleId: created.id });
  } catch (error) {
    return toActionError(error);
  }
}

export async function updateVehicleAction(
  slug: string,
  vehicleId: string,
  input: z.input<typeof vehicleInputSchema>,
): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(vehicleId);
    if (!id.success) return fail("That vehicle was not found.");
    const parsed = vehicleInputSchema.safeParse(input);
    if (!parsed.success) return fail(CHECK_FIELDS, zodFieldErrors(parsed.error));
    const workspaceId = ctx.workspace.id;

    const outcome = await getDb().transaction(async (tx) => {
      const [current] = await tx
        .select({ currency: vehicles.currency })
        .from(vehicles)
        .where(and(eq(vehicles.id, id.data), eq(vehicles.workspaceId, workspaceId)))
        .for("update");
      if (!current) return "missing" as const;
      if (current.currency !== parsed.data.currency) {
        const [held] = await tx.select({ n: count() }).from(positions).where(eq(positions.vehicleId, id.data));
        const [flows] = await tx.select({ n: count() }).from(cashFlows).where(eq(cashFlows.vehicleId, id.data));
        if ((held?.n ?? 0) > 0 || (flows?.n ?? 0) > 0) return "currency_locked" as const;
      }
      await tx.update(vehicles).set(parsed.data).where(eq(vehicles.id, id.data));
      await audit(ctx, "vehicle.update", "vehicle", id.data, { name: parsed.data.name }, tx);
      return "updated" as const;
    });
    if (outcome === "missing") return fail("That vehicle was not found.");
    if (outcome === "currency_locked") {
      return fail(CHECK_FIELDS, {
        currency: "The currency can’t change once the vehicle holds positions or ledger entries.",
      });
    }

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

// ---------- positions ----------

/** Instrument terms only apply to SAFEs and notes; interest and maturity only to notes. */
function instrumentTerms(input: {
  instrument: Instrument;
  valuationCap: number | null;
  discountPct: number | null;
  interestPct: number | null;
  maturityOn: string | null;
}) {
  const convertible = isConvertible(input.instrument);
  const note = input.instrument === "convertible";
  return {
    valuationCap: convertible ? input.valuationCap : null,
    discountPct: convertible ? input.discountPct : null,
    interestPct: note ? input.interestPct : null,
    maturityOn: note ? input.maturityOn : null,
  };
}

/** A position of this workspace with its vehicle's currency, locked for the rest of the transaction. */
async function lockPosition(tx: Tx, workspaceId: string, positionId: string) {
  const [row] = await tx
    .select({ position: positions, vehicleCurrency: vehicles.currency })
    .from(positions)
    .innerJoin(vehicles, eq(vehicles.id, positions.vehicleId))
    .where(and(eq(positions.id, positionId), eq(positions.workspaceId, workspaceId)))
    .for("update", { of: positions });
  return row ?? null;
}

const createPositionSchema = z.object({ recordInvestment: z.boolean() });

export async function createPositionAction(
  slug: string,
  input: z.input<ReturnType<typeof positionInputSchema>> & z.input<typeof createPositionSchema>,
): Promise<ActionResult<{ positionId: string }>> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = positionInputSchema(today()).safeParse(input);
    const options = createPositionSchema.safeParse(input);
    if (!parsed.success) return fail(CHECK_FIELDS, zodFieldErrors(parsed.error));
    if (!options.success) return fail(CHECK_FIELDS, zodFieldErrors(options.error));
    const data = parsed.data;
    const workspaceId = ctx.workspace.id;

    const [vehicle, company] = await Promise.all([findVehicle(workspaceId, data.vehicleId), findCompany(workspaceId, data.companyId)]);
    if (!vehicle) return fail(CHECK_FIELDS, { vehicleId: "Pick one of your vehicles" });
    if (!company) return fail(CHECK_FIELDS, { companyId: "Pick one of your companies" });
    const fx = fxFields(needsFx(data.currency, vehicle.currency), data);
    if (!fx.ok) return fail(CHECK_FIELDS, fx.fieldErrors);

    const limit = ctx.access.limits.positions;
    const created = await getDb().transaction(async (tx) => {
      await lockWorkspace(tx, "positions", workspaceId);
      if (positionLimitReached(await countCountedPositions(workspaceId, tx), limit)) return null;

      const [row] = await tx
        .insert(positions)
        .values({
          workspaceId,
          vehicleId: vehicle.id,
          companyId: company.id,
          instrument: data.instrument,
          currency: data.currency,
          investedOn: data.investedOn,
          cost: data.cost,
          fxRate: fx.fxRate,
          fxDate: fx.fxDate,
          ownershipPct: data.ownershipPct,
          shares: data.shares,
          ...instrumentTerms(data),
          notes: data.notes,
        })
        .returning({ id: positions.id });
      if (options.data.recordInvestment) {
        await tx.insert(cashFlows).values({
          workspaceId,
          vehicleId: vehicle.id,
          positionId: row!.id,
          kind: "investment",
          amount: toVehicleCurrency(data.cost, fx.fxRate),
          flowDate: data.investedOn,
          createdBy: ctx.user.id,
        });
      }
      await audit(
        ctx,
        "position.create",
        "position",
        row!.id,
        { vehicleId: vehicle.id, companyId: company.id, instrument: data.instrument, cost: data.cost, currency: data.currency, ledger: options.data.recordInvestment },
        tx,
      );
      return row!;
    });
    if (!created) {
      return fail(`Your plan holds up to ${integer(limit)} positions. Investor Fund has no limit.`);
    }

    refresh();
    return ok({ positionId: created.id });
  } catch (error) {
    return toActionError(error);
  }
}

/**
 * Saves a position's details. A linked ledger investment still matching the old cost and date
 * follows the change; one edited by hand in the ledger is left alone.
 */
export async function updatePositionAction(
  slug: string,
  positionId: string,
  input: z.input<ReturnType<typeof positionInputSchema>>,
): Promise<ActionResult<{ ledgerSynced: boolean }>> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(positionId);
    if (!id.success) return fail(POSITION_GONE);
    const parsed = positionInputSchema(today()).safeParse(input);
    if (!parsed.success) return fail(CHECK_FIELDS, zodFieldErrors(parsed.error));
    const data = parsed.data;
    const workspaceId = ctx.workspace.id;
    const company = await findCompany(workspaceId, data.companyId);
    if (!company) return fail(CHECK_FIELDS, { companyId: "Pick one of your companies" });

    const outcome = await getDb().transaction(async (tx) => {
      const found = await lockPosition(tx, workspaceId, id.data);
      if (!found) return { kind: "missing" as const };
      const { position: before, vehicleCurrency } = found;
      const fieldErrors: Record<string, string> = {};
      if (data.vehicleId !== before.vehicleId) fieldErrors.vehicleId = "A position stays in the vehicle it was bought through";
      if (data.instrument !== before.instrument && (before.status === "converted" || before.convertedFromId)) {
        fieldErrors.instrument = "The instrument is fixed once a conversion involves this position";
      }
      if (data.currency !== before.currency) {
        const [marked] = await tx.select({ n: count() }).from(marks).where(eq(marks.positionId, before.id));
        if ((marked?.n ?? 0) > 0) fieldErrors.currency = "The currency can’t change once the position has marks";
      }
      const fx = fxFields(needsFx(data.currency, vehicleCurrency), data);
      if (!fx.ok) Object.assign(fieldErrors, fx.fieldErrors);
      if (Object.keys(fieldErrors).length > 0 || !fx.ok) return { kind: "invalid" as const, fieldErrors };

      await tx
        .update(positions)
        .set({
          companyId: company.id,
          instrument: data.instrument,
          currency: data.currency,
          investedOn: data.investedOn,
          cost: data.cost,
          fxRate: fx.fxRate,
          fxDate: fx.fxDate,
          ownershipPct: data.ownershipPct,
          shares: data.shares,
          ...instrumentTerms(data),
          notes: data.notes,
        })
        .where(eq(positions.id, before.id));

      const linked = await tx
        .select({ id: cashFlows.id, amount: cashFlows.amount, flowDate: cashFlows.flowDate })
        .from(cashFlows)
        .where(and(eq(cashFlows.positionId, before.id), eq(cashFlows.kind, "investment")));
      const untouched =
        linked.length === 1 &&
        linked[0]!.amount === toVehicleCurrency(before.cost, before.fxRate) &&
        linked[0]!.flowDate === before.investedOn;
      if (untouched) {
        await tx
          .update(cashFlows)
          .set({ amount: toVehicleCurrency(data.cost, fx.fxRate), flowDate: data.investedOn })
          .where(eq(cashFlows.id, linked[0]!.id));
      }
      await audit(ctx, "position.update", "position", before.id, { cost: data.cost, currency: data.currency, ledgerSynced: untouched }, tx);
      return { kind: "updated" as const, ledgerSynced: untouched };
    });
    if (outcome.kind === "missing") return fail(POSITION_GONE);
    if (outcome.kind === "invalid") return fail(CHECK_FIELDS, outcome.fieldErrors);

    refresh();
    return ok({ ledgerSynced: outcome.ledgerSynced });
  } catch (error) {
    return toActionError(error);
  }
}

/**
 * Deletes a position entered by mistake, with its ledger entries. Refused once it has marks
 * or a conversion involves it, because mark history is never rewritten.
 */
export async function deletePositionAction(slug: string, positionId: string): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const id = z.uuid().safeParse(positionId);
    if (!id.success) return fail(POSITION_GONE);
    const workspaceId = ctx.workspace.id;

    const outcome = await getDb().transaction(async (tx) => {
      const found = await lockPosition(tx, workspaceId, id.data);
      if (!found) return "missing" as const;
      const [marked] = await tx.select({ n: count() }).from(marks).where(eq(marks.positionId, id.data));
      const [successor] = await tx.select({ n: count() }).from(positions).where(eq(positions.convertedFromId, id.data));
      if ((marked?.n ?? 0) > 0 || (successor?.n ?? 0) > 0 || found.position.convertedFromId) return "kept" as const;

      const removed = await tx.delete(cashFlows).where(eq(cashFlows.positionId, id.data)).returning({ id: cashFlows.id });
      await tx.delete(positions).where(eq(positions.id, id.data));
      await audit(ctx, "position.delete", "position", id.data, { cashFlowsDeleted: removed.length }, tx);
      return "deleted" as const;
    });
    if (outcome === "missing") return fail(POSITION_GONE);
    if (outcome === "kept") return fail("Positions with marks or a conversion stay on record. Exit or write it off instead.");

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

// ---------- marks ----------

/** Appends a mark. Marks are never edited or replaced: the latest one is the value. */
export async function addMarkAction(slug: string, input: z.input<ReturnType<typeof markInputSchema>>): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = markInputSchema(today()).safeParse(input);
    if (!parsed.success) return fail(CHECK_FIELDS, zodFieldErrors(parsed.error));
    const data = parsed.data;
    const workspaceId = ctx.workspace.id;

    const outcome = await getDb().transaction(async (tx) => {
      const found = await lockPosition(tx, workspaceId, data.positionId);
      if (!found) return { kind: "missing" as const };
      const { position, vehicleCurrency } = found;
      if (position.status !== "active") return { kind: "closed" as const };
      if (data.markedOn < position.investedOn) {
        return { kind: "invalid" as const, fieldErrors: { markedOn: `Pick a date on or after ${date(position.investedOn)}` } };
      }
      const fx = fxFields(needsFx(position.currency, vehicleCurrency), data);
      if (!fx.ok) return { kind: "invalid" as const, fieldErrors: fx.fieldErrors };

      const [mark] = await tx
        .insert(marks)
        .values({
          positionId: position.id,
          markedOn: data.markedOn,
          value: data.value,
          method: data.method,
          fxRate: fx.fxRate,
          fxDate: fx.fxDate,
          note: data.note,
          createdBy: ctx.user.id,
        })
        .returning({ id: marks.id });
      await audit(ctx, "position.mark", "position", position.id, { markId: mark!.id, value: data.value, method: data.method, markedOn: data.markedOn }, tx);
      return { kind: "added" as const, markId: mark!.id };
    });
    if (outcome.kind === "missing") return fail(POSITION_GONE);
    if (outcome.kind === "closed") return fail("Only active positions take new marks.");
    if (outcome.kind === "invalid") return fail(CHECK_FIELDS, outcome.fieldErrors);

    await emitPositionMarked(workspaceId, data.positionId, outcome.markId);
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

// ---------- conversion, exit, write-off ----------

/**
 * Converts an active SAFE or note on a priced round: creates the equity position (same cost
 * basis, linked through convertedFromId) with the computed shares and ownership, marks it at
 * the round price, and marks the SAFE or note "converted".
 */
export async function convertPositionAction(
  slug: string,
  input: z.input<ReturnType<typeof conversionInputSchema>>,
): Promise<ActionResult<{ positionId: string }>> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = conversionInputSchema(today()).safeParse(input);
    if (!parsed.success) return fail(CHECK_FIELDS, zodFieldErrors(parsed.error));
    const data = parsed.data;
    const workspaceId = ctx.workspace.id;

    const outcome = await getDb().transaction(async (tx) => {
      const found = await lockPosition(tx, workspaceId, data.positionId);
      if (!found) return { kind: "missing" as const };
      const { position: source, vehicleCurrency } = found;
      if (source.status !== "active" || !isConvertible(source.instrument)) return { kind: "not_convertible" as const };
      const fx = fxFields(needsFx(source.currency, vehicleCurrency), data);
      if (!fx.ok) return { kind: "invalid" as const, fieldErrors: fx.fieldErrors };

      const result = convertAtPricedRound(
        {
          instrument: source.instrument,
          principal: source.cost,
          valuationCap: source.valuationCap,
          discountPct: source.discountPct,
          interestPct: source.interestPct,
          investedOn: source.investedOn,
        },
        { convertedOn: data.convertedOn, preMoneyValuation: data.preMoneyValuation, newMoney: data.newMoney, price: data.price },
      );
      if (!result.ok) return { kind: "refused" as const, error: result.error };
      const c = result.conversion;

      const summary = [
        `Converted from ${INSTRUMENT_LABEL[source.instrument]} on ${date(data.convertedOn)} at the ${CONVERSION_BASIS_LABEL[c.basis].toLowerCase()} price:`,
        `${integer(c.shares)} shares at ${sharePrice(c.conversionPrice, source.currency)} each (round price ${sharePrice(c.roundPrice, source.currency)}).`,
        data.note ?? "",
      ]
        .join(" ")
        .trim();
      const [equity] = await tx
        .insert(positions)
        .values({
          workspaceId,
          vehicleId: source.vehicleId,
          companyId: source.companyId,
          instrument: "equity",
          currency: source.currency,
          investedOn: data.convertedOn,
          cost: source.cost,
          fxRate: source.fxRate,
          fxDate: source.fxDate,
          ownershipPct: c.ownershipPct,
          shares: c.shares,
          convertedFromId: source.id,
          notes: summary,
        })
        .returning({ id: positions.id });
      await tx.update(positions).set({ status: "converted", convertedOn: data.convertedOn }).where(eq(positions.id, source.id));
      const [mark] = await tx
        .insert(marks)
        .values({
          positionId: equity!.id,
          markedOn: data.convertedOn,
          value: c.valueAtRoundPrice,
          method: "last_priced_round",
          fxRate: fx.fxRate,
          fxDate: fx.fxDate,
          note: "Priced round at conversion",
          createdBy: ctx.user.id,
        })
        .returning({ id: marks.id });
      await audit(
        ctx,
        "position.convert",
        "position",
        source.id,
        {
          equityPositionId: equity!.id,
          convertedOn: data.convertedOn,
          preMoneyValuation: data.preMoneyValuation,
          newMoney: data.newMoney,
          roundPrice: c.roundPrice,
          conversionPrice: c.conversionPrice,
          basis: c.basis,
          accruedInterest: c.accruedInterest,
          shares: c.shares,
          ownershipPct: c.ownershipPct,
        },
        tx,
      );
      return { kind: "converted" as const, positionId: equity!.id, markId: mark!.id };
    });
    if (outcome.kind === "missing") return fail(POSITION_GONE);
    if (outcome.kind === "not_convertible") return fail("Only an active SAFE or convertible note can convert.");
    if (outcome.kind === "invalid") return fail(CHECK_FIELDS, outcome.fieldErrors);
    if (outcome.kind === "refused") return fail(outcome.error);

    await emitPositionMarked(workspaceId, outcome.positionId, outcome.markId);
    refresh();
    return ok({ positionId: outcome.positionId });
  } catch (error) {
    return toActionError(error);
  }
}

/** Closes a position as exited: a zero "exited" mark, and the proceeds in the ledger. */
export async function exitPositionAction(slug: string, input: z.input<ReturnType<typeof exitInputSchema>>): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = exitInputSchema(today()).safeParse(input);
    if (!parsed.success) return fail(CHECK_FIELDS, zodFieldErrors(parsed.error));
    const data = parsed.data;
    const workspaceId = ctx.workspace.id;

    const outcome = await getDb().transaction(async (tx) => {
      const found = await lockPosition(tx, workspaceId, data.positionId);
      if (!found) return { kind: "missing" as const };
      const { position } = found;
      if (position.status !== "active") return { kind: "closed" as const };
      if (data.exitedOn < position.investedOn) {
        return { kind: "invalid" as const, fieldErrors: { exitedOn: `Pick a date on or after ${date(position.investedOn)}` } };
      }
      await tx.update(positions).set({ status: "exited" }).where(eq(positions.id, position.id));
      const [mark] = await tx
        .insert(marks)
        .values({
          positionId: position.id,
          markedOn: data.exitedOn,
          value: 0,
          method: "exited",
          fxRate: position.fxRate,
          fxDate: position.fxDate,
          note: data.note ?? "Exited",
          createdBy: ctx.user.id,
        })
        .returning({ id: marks.id });
      if (data.proceeds > 0) {
        await tx.insert(cashFlows).values({
          workspaceId,
          vehicleId: position.vehicleId,
          positionId: position.id,
          kind: "proceeds",
          amount: data.proceeds,
          flowDate: data.exitedOn,
          note: data.note,
          createdBy: ctx.user.id,
        });
      }
      await audit(ctx, "position.exit", "position", position.id, { exitedOn: data.exitedOn, proceeds: data.proceeds }, tx);
      return { kind: "exited" as const, markId: mark!.id };
    });
    if (outcome.kind === "missing") return fail(POSITION_GONE);
    if (outcome.kind === "closed") return fail("This position is already closed.");
    if (outcome.kind === "invalid") return fail(CHECK_FIELDS, outcome.fieldErrors);

    await emitPositionMarked(workspaceId, data.positionId, outcome.markId);
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

/** Writes a position off: a zero "written down" mark and the written-off status. */
export async function writeOffPositionAction(
  slug: string,
  input: z.input<ReturnType<typeof writeOffInputSchema>>,
): Promise<ActionResult> {
  try {
    const ctx = await authorizeWorkspace(slug, FEATURE);
    const parsed = writeOffInputSchema(today()).safeParse(input);
    if (!parsed.success) return fail(CHECK_FIELDS, zodFieldErrors(parsed.error));
    const data = parsed.data;
    const workspaceId = ctx.workspace.id;

    const outcome = await getDb().transaction(async (tx) => {
      const found = await lockPosition(tx, workspaceId, data.positionId);
      if (!found) return { kind: "missing" as const };
      const { position } = found;
      if (position.status !== "active") return { kind: "closed" as const };
      if (data.writtenOffOn < position.investedOn) {
        return { kind: "invalid" as const, fieldErrors: { writtenOffOn: `Pick a date on or after ${date(position.investedOn)}` } };
      }
      await tx.update(positions).set({ status: "written_off" }).where(eq(positions.id, position.id));
      await tx.insert(marks).values({
        positionId: position.id,
        markedOn: data.writtenOffOn,
        value: 0,
        method: "written_down",
        fxRate: position.fxRate,
        fxDate: position.fxDate,
        note: data.note ?? "Written off",
        createdBy: ctx.user.id,
      });
      await audit(ctx, "position.write_off", "position", position.id, { writtenOffOn: data.writtenOffOn }, tx);
      return { kind: "written_off" as const };
    });
    if (outcome.kind === "missing") return fail(POSITION_GONE);
    if (outcome.kind === "closed") return fail("This position is already closed.");
    if (outcome.kind === "invalid") return fail(CHECK_FIELDS, outcome.fieldErrors);

    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
