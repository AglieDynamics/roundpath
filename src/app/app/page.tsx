import { redirect } from "next/navigation";
import { Suspense } from "react";
import s from "@/components/app/app.module.css";
import { PageSkeleton } from "@/components/ui/States";
import { listWorkspaces, requireUser } from "@/lib/session";

/** After sign-in: the first workspace, or onboarding when the user has none yet. */
async function Resolve(): Promise<null> {
  const user = await requireUser("/app");
  const [first] = await listWorkspaces(user.id);
  redirect(first ? `/w/${first.slug}` : "/onboarding");
}

export default function AppEntry() {
  return (
    <main className={`wrap ${s.main}`}>
      <Suspense fallback={<PageSkeleton blocks={2} />}>
        <Resolve />
      </Suspense>
    </main>
  );
}
