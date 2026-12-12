import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/ui/States";
import { requireWorkspace } from "@/lib/session";

/** A workspace opens on its main view: the raise board for founders, Portfolio for investors. */
async function Open({ params }: { params: Promise<{ slug: string }> }): Promise<null> {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  redirect(ctx.workspace.kind === "founder" ? `/w/${slug}/raise` : `/w/${slug}/portfolio`);
}

export default function WorkspaceHome({ params }: PageProps<"/w/[slug]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Open params={params} />
    </Suspense>
  );
}
