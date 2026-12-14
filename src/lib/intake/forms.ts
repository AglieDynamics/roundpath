import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { files, pitchForms, subscriptions, workspaces } from "@/db/schema";
import { accessFromSubscription } from "@/lib/api/workspace-access";
import { canUse } from "@/lib/entitlements";
import type { FormQuestion } from "./fields";
import { isFormSlug, logoPath } from "./form-rules";

/** A pitch form that takes applications right now, with what the public page shows. */
export type PublicForm = {
  workspaceId: string;
  investorName: string;
  slug: string;
  title: string;
  intro: string | null;
  accentColor: string | null;
  /** The uploaded logo, when its upload finished: the file and the public URL that serves it. */
  logo: { fileId: string; url: string } | null;
  questions: FormQuestion[];
  /** Founders get their deck scorecard by email once it's ready. */
  sharesScorecard: boolean;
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
    .select({ form: pitchForms, workspace: workspaces, subscription: subscriptions, logoId: files.id })
    .from(pitchForms)
    .innerJoin(workspaces, eq(workspaces.id, pitchForms.workspaceId))
    .leftJoin(subscriptions, eq(subscriptions.workspaceId, workspaces.id))
    .leftJoin(
      files,
      and(
        eq(files.id, pitchForms.logoFileId),
        eq(files.workspaceId, pitchForms.workspaceId),
        eq(files.purpose, "logo"),
        eq(files.status, "ready"),
      ),
    )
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
    logo: row.logoId ? { fileId: row.logoId, url: logoPath(row.form.slug, row.logoId) } : null,
    questions: row.form.questions,
    sharesScorecard: row.form.shareScorecardWithFounder,
    embedAllowed: canUse(access, "embed_form"),
  };
}

export type PitchFormRow = typeof pitchForms.$inferSelect;

/** The workspace's form settings, or null before the first save. */
export async function loadPitchForm(workspaceId: string): Promise<PitchFormRow | null> {
  const [row] = await getDb().select().from(pitchForms).where(eq(pitchForms.workspaceId, workspaceId)).limit(1);
  return row ?? null;
}
