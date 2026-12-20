import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { DataRoomPreview } from "@/components/raise/data-room/DataRoomPreview";
import { GrantDetailView } from "@/components/raise/data-room/GrantDetailView";
import { PageHeader } from "@/components/ui/Layout";
import { ReadOnlyBanner, SoftWall } from "@/components/ui/SoftWall";
import { PageSkeleton } from "@/components/ui/States";
import { canUse, canView } from "@/lib/entitlements";
import { listAccess, listDataRoom, listGrants, listShareableInvestors, listVerifications } from "@/lib/raise/data-room";
import { hasRole, requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "Data room access" };

/** Enough history for any real diligence; older entries stay in the audit log. */
const HISTORY_LIMIT = 500;

async function GrantDetail({ params }: { params: Promise<{ slug: string; grantId: string }> }) {
  const { slug, grantId } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "founder" || !z.uuid().safeParse(grantId).success) notFound();
  const workspaceId = ctx.workspace.id;

  if (!canView(ctx.access, "raise_crm")) {
    const [folders, investors] = await Promise.all([listDataRoom(workspaceId), listShareableInvestors(workspaceId)]);
    return (
      <>
        <PageHeader title="Data room access" />
        <SoftWall
          ctx={ctx}
          feature="raise_crm"
          title="See who reads your diligence files"
          description="Every confirmation, view and download, with the person’s verified email."
          preview={<DataRoomPreview folders={folders} investors={investors} />}
        />
      </>
    );
  }

  const [[grant], folders, entries, verifications] = await Promise.all([
    listGrants(workspaceId, { grantId }),
    listDataRoom(workspaceId),
    listAccess(workspaceId, { grantId, limit: HISTORY_LIMIT }),
    listVerifications(workspaceId, grantId),
  ]);
  if (!grant) notFound();

  return (
    <GrantDetailView
      slug={slug}
      grant={grant}
      folders={folders.map((f) => ({ id: f.id, name: f.name }))}
      entries={entries}
      verifications={verifications}
      canEdit={canUse(ctx.access, "raise_crm") && hasRole(ctx, "member")}
      canManage={hasRole(ctx, "member")}
      now={new Date()}
      notice={<ReadOnlyBanner ctx={ctx} feature="raise_crm" />}
    />
  );
}

export default function GrantDetailPage({ params }: PageProps<"/w/[slug]/raise/data-room/access/[grantId]">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <GrantDetail params={params} />
    </Suspense>
  );
}
