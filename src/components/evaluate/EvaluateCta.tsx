import { ButtonLink } from "@/components/ui/Button";
import { getCurrentUser, listWorkspaces } from "@/lib/session";

/**
 * Where "Start" goes: a signed-in founder's evaluations, onboarding for someone without a
 * founder workspace, sign-up for everyone else. Reads the session, so render it in Suspense.
 */
export async function EvaluateCta() {
  const user = await getCurrentUser();
  if (!user) {
    return <ButtonLink href="/sign-up?next=%2Fapp">Create a free account</ButtonLink>;
  }
  const founder = (await listWorkspaces(user.id)).find((w) => w.kind === "founder");
  if (!founder) {
    return <ButtonLink href="/onboarding">Set up a founder workspace</ButtonLink>;
  }
  return <ButtonLink href={`/w/${founder.slug}/raise/evaluations`}>Open your evaluations</ButtonLink>;
}
