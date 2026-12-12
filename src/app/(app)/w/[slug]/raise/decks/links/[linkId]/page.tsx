import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { DecksPreview } from "@/components/raise/decks/DecksPreview";
import { LinkDetailView } from "@/components/raise/decks/LinkDetailView";
import { PageHeader } from "@/components/ui/Layout";
import { ReadOnlyBanner, SoftWall } from "@/components/ui/SoftWall";
import { PageSkeleton } from "@/components/ui/States";
import { canUse, canView } from "@/lib/entitlements";
import { getDeckLinkDetail, listBoardInvestors, listDeckLinks, listDeckVersions } from "@/lib/raise/decks";
import { hasRole, requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "Tracked link" };

async function LinkDetail({ params }: { params: Promise<{ slug: string; linkId: string }> }) {
  const { slug, linkId } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "founder" || !z.uuid().safeParse(linkId).success) notFound();
  const workspaceId = ctx.workspace.id;

  if (!canView(ctx.access, "raise_crm")) {
    const [decks, links, investors] = await Promise.all([
      listDeckVersions(workspaceId),
      listDeckLinks(workspaceId),
      listBoardInvestors(workspaceId),
    ]);
    return (
      <>
        <PageHeader title="Tracked link" />
        <SoftWall
          ctx={ctx}
          feature="raise_crm"
          title="Know who reads your deck"
          description="Link analytics show every viewing session and the time spent on each page."
          preview={<DecksPreview decks={decks} links={links} investors={investors} />}
        />
      </>
    );
  }

  const link = await getDeckLinkDetail(workspaceId, linkId);
  if (!link) notFound();

  return (
    <LinkDetailView
      slug={slug}
      link={link}
      canEdit={canUse(ctx.access, "raise_crm") && hasRole(ctx, "member")}
      now={new Date()}
      notice={<ReadOnlyBanner ctx={ctx} feature="raise_crm" />}
    />
  );
}

export default function LinkDetailPage({ params }: PageProps<"/w/[slug]/raise/decks/links/[linkId]">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <LinkDetail params={params} />
    </Suspense>
  );
}
