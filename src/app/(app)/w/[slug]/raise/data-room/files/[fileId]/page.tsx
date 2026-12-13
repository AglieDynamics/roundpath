import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { DataRoomPreview } from "@/components/raise/data-room/DataRoomPreview";
import { FileDetailView } from "@/components/raise/data-room/FileDetailView";
import { PageHeader } from "@/components/ui/Layout";
import { SoftWall } from "@/components/ui/SoftWall";
import { PageSkeleton } from "@/components/ui/States";
import { canView } from "@/lib/entitlements";
import { getDataRoomFile, listAccess, listDataRoom, listGrants, listShareableInvestors } from "@/lib/raise/data-room";
import { requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "Data room file" };

/** Enough history for any real diligence; older entries stay in the audit log. */
const HISTORY_LIMIT = 500;

async function FileDetail({ params }: { params: Promise<{ slug: string; fileId: string }> }) {
  const { slug, fileId } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "founder" || !z.uuid().safeParse(fileId).success) notFound();
  const workspaceId = ctx.workspace.id;

  if (!canView(ctx.access, "raise_crm")) {
    const [folders, investors] = await Promise.all([listDataRoom(workspaceId), listShareableInvestors(workspaceId)]);
    return (
      <>
        <PageHeader title="Data room file" />
        <SoftWall
          ctx={ctx}
          feature="raise_crm"
          title="See who reads your diligence files"
          description="Every view and download of each file, with the person’s verified email."
          preview={<DataRoomPreview folders={folders} investors={investors} />}
        />
      </>
    );
  }

  const [file, grants, entries] = await Promise.all([
    getDataRoomFile(workspaceId, fileId),
    listGrants(workspaceId),
    listAccess(workspaceId, { dataRoomFileId: fileId, limit: HISTORY_LIMIT }),
  ]);
  if (!file) notFound();

  return (
    <FileDetailView
      slug={slug}
      file={file}
      grants={grants.filter((g) => g.folderIds.includes(file.folderId))}
      entries={entries}
      now={new Date()}
    />
  );
}

export default function DataRoomFilePage({ params }: PageProps<"/w/[slug]/raise/data-room/files/[fileId]">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <FileDetail params={params} />
    </Suspense>
  );
}
