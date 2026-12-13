import "server-only";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { pitchForms, subscriptions, workspaces } from "@/db/schema";
import { accessFromSubscription } from "@/lib/api/workspace-access";
import { canUse } from "@/lib/entitlements";
import type { FormQuestion } from "./fields";
import { isFormSlug } from "./form-rules";

/** A pitch form that takes applications right now, with what the public page shows. */
export type PublicForm = {
  workspaceId: string;
  investorName: string;
  slug: string;
  title: string;
  intro: string | null;
  accentColor: string | null;
  questions: FormQuestion[];
  /** Investor Fund: the form may be embedded on the investor's own site. */
  embedAllowed: boolean;
};

/**
 * The live form behind a public slug, or null: unknown slug, form turned off, sandbox
 * workspace, or a plan without the hosted form. Callers answer every null with the same
 * generic not-found, so nothing reveals which of these it was.
 */
export async function findPublicForm(slug: string): Promise<PublicForm | null> {
  if (!isFormSlug(slug)) return null;
  const [row] = await getDb()
    .select({ form: pitchForms, workspace: workspaces, subscription: subscriptions })
    .from(pitchForms)
    .innerJoin(workspaces, eq(workspaces.id, pitchForms.workspaceId))
    .leftJoin(subscriptions, eq(subscriptions.workspaceId, workspaces.id))
    .where(eq(pitchForms.slug, slug))
    .limit(1);
  if (!row || !row.form.active || row.workspace.kind !== "investor" || row.workspace.sandboxOf) return null;
  const access = accessFromSubscription(row.subscription);
  if (!canUse(access, "hosted_form")) return null;
  return {
    workspaceId: row.workspace.id,
    investorName: row.workspace.name,
    slug: row.form.slug,
    title: row.form.title,
    intro: row.form.intro,
    accentColor: row.form.accentColor,
    questions: row.form.questions,
    embedAllowed: canUse(access, "embed_form"),
  };
}

export type PitchFormRow = typeof pitchForms.$inferSelect;

/** The workspace's form settings, or null before the first save. */
export async function loadPitchForm(workspaceId: string): Promise<PitchFormRow | null> {
  const [row] = await getDb().select().from(pitchForms).where(eq(pitchForms.workspaceId, workspaceId)).limit(1);
  return row ?? null;
}
