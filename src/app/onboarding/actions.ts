"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { fail, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { parseAmount } from "@/lib/format";
import { getCurrentUser } from "@/lib/session";
import { COMPANY_STAGES, CURRENCIES } from "@/lib/taxonomy";
import { createWorkspace } from "@/lib/workspaces";

const website = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : /^https?:\/\//i.test(v) ? v : `https://${v}`))
  .pipe(z.url("Use a full web address, e.g. https://acme.com").nullable());

const schema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("founder"),
    name: z.string().trim().min(2, "Add your company name").max(80),
    website,
    stage: z.enum(COMPANY_STAGES, "Pick your stage"),
    currency: z.enum(CURRENCIES),
    roundTarget: z
      .string()
      .transform((v) => (v.trim() === "" ? null : parseAmount(v)))
      .refine((v) => v === null || v > 0, "Use an amount such as 1,500,000 or 1.5m"),
  }),
  z.object({
    kind: z.literal("investor"),
    name: z.string().trim().min(2, "Add your fund or firm name").max(80),
  }),
]);

export type OnboardingState = ActionResult<null> | null;

export async function createWorkspaceAction(_prev: OnboardingState, formData: FormData): Promise<OnboardingState> {
  const parsed = schema.safeParse({
    kind: formData.get("kind"),
    name: formData.get("name") ?? "",
    website: formData.get("website") ?? "",
    stage: formData.get("stage") ?? "",
    currency: formData.get("currency") ?? "EUR",
    roundTarget: formData.get("roundTarget") ?? "",
  });
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));

  let slug: string;
  try {
    const user = await getCurrentUser();
    if (!user) return fail("Your session has ended. Sign in again.");
    ({ slug } = await createWorkspace(user.id, parsed.data));
  } catch (error) {
    return toActionError(error);
  }
  redirect(`/w/${slug}`);
}
