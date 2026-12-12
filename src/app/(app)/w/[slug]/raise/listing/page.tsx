import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ListingEditor } from "@/components/raise/listing/ListingEditor";
import { PageHeader } from "@/components/ui/Layout";
import { PageSkeleton } from "@/components/ui/States";
import { loadListingEditor } from "@/lib/portfolio/listing";
import { loadGeography } from "@/lib/portfolio/sourcing";
import { hasRole, requireWorkspace } from "@/lib/session";

async function ListingContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "founder") notFound();
  const [editor, geography] = await Promise.all([loadListingEditor(ctx.workspace.id, ctx.user), loadGeography()]);

  return (
    <>
      <PageHeader
        title="Sourcing listing"
        description="List your company for investors on RoundPath. Signed-in investors see it ranked against their thesis while it’s published; edit or take it down any time."
      />
      <ListingEditor
        slug={slug}
        workspaceId={ctx.workspace.id}
        initial={editor.draft}
        state={editor.state}
        decks={editor.decks}
        countries={geography.countries}
        canEdit={hasRole(ctx, "member")}
      />
    </>
  );
}

export default function ListingPage({ params }: PageProps<"/w/[slug]/raise/listing">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <ListingContent params={params} />
    </Suspense>
  );
}
