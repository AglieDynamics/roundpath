"use server";

import { and, eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { staffMembers, user } from "@/db/schema";
import { staffRole } from "@/db/schema/enums";
import { fail, ok, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { authorizeStaff, ReviewRejected, toReviewActionError } from "@/lib/review/access";

const addSchema = z.object({
  email: z.email("Enter the email they sign in with").transform((e) => e.trim().toLowerCase()),
  role: z.enum(staffRole.enumValues, "Pick a role"),
  freelance: z.boolean(),
  isLead: z.boolean(),
});

/** A lead adds an existing RoundPath user to the reviewer roster. */
export async function addReviewerAction(input: z.input<typeof addSchema>): Promise<ActionResult<{ name: string }>> {
  try {
    const staff = await authorizeStaff({ lead: true });
    const parsed = addSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form.", zodFieldErrors(parsed.error));
    const { email, role, freelance, isLead } = parsed.data;

    const db = getDb();
    const [person] = await db
      .select({ id: user.id, name: user.name, staffActive: staffMembers.active })
      .from(user)
      .leftJoin(staffMembers, eq(staffMembers.userId, user.id))
      .where(eq(sql`lower(${user.email})`, email))
      .limit(1);
    if (!person) {
      const message = "No RoundPath account uses that email. Ask them to sign up first, then add them.";
      return fail(message, { email: message });
    }
    if (person.staffActive !== null) {
      const message = person.staffActive ? `${person.name} is already on the roster.` : `${person.name} is on the roster but inactive. Reactivate them below.`;
      return fail(message, { email: message });
    }

    await db.transaction(async (tx) => {
      await tx.insert(staffMembers).values({ userId: person.id, role, freelance, isLead });
      await recordAudit(
        { actorType: "staff", actorId: staff.user.id, action: "review.roster_add", targetType: "user", targetId: person.id, meta: { role, freelance, isLead } },
        tx,
      );
    });
    refresh();
    return ok({ name: person.name });
  } catch (error) {
    return toReviewActionError(error);
  }
}

const activeSchema = z.object({ userId: z.string().min(1), active: z.boolean() });

/**
 * Deactivates or reactivates a reviewer. Nobody is deleted, so signed gates keep their
 * signer; the last active lead can't be deactivated.
 */
export async function setReviewerActiveAction(input: z.input<typeof activeSchema>): Promise<ActionResult> {
  try {
    const staff = await authorizeStaff({ lead: true });
    const parsed = activeSchema.safeParse(input);
    if (!parsed.success) return fail("That reviewer was not found.");
    const { userId, active } = parsed.data;

    await getDb().transaction(async (tx) => {
      // Lock the active leads so two leads can't deactivate each other at the same time.
      const leads = await tx
        .select({ userId: staffMembers.userId })
        .from(staffMembers)
        .where(and(eq(staffMembers.isLead, true), eq(staffMembers.active, true)))
        .for("update");
      const [member] = await tx.select().from(staffMembers).where(eq(staffMembers.userId, userId)).for("update").limit(1);
      if (!member) throw new ReviewRejected("That reviewer was not found.");
      if (member.active === active) return;
      if (!active && member.isLead && leads.length <= 1) throw new ReviewRejected("Keep at least one active lead on the roster.");
      await tx.update(staffMembers).set({ active }).where(eq(staffMembers.userId, userId));
      await recordAudit(
        { actorType: "staff", actorId: staff.user.id, action: active ? "review.roster_reactivate" : "review.roster_deactivate", targetType: "user", targetId: userId },
        tx,
      );
    });
    refresh();
    return ok(null);
  } catch (error) {
    return toReviewActionError(error);
  }
}
