import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AccessLog } from "@/components/raise/data-room/AccessLog";
import { DataRoomPreview } from "@/components/raise/data-room/DataRoomPreview";
import { FolderCard } from "@/components/raise/data-room/FolderCard";
import { NewFolderButton } from "@/components/raise/data-room/FolderControls";
import { ShareAccessButton } from "@/components/raise/data-room/GrantDialogs";
import { GrantsTable } from "@/components/raise/data-room/GrantsTable";
import { UsageMeter } from "@/components/raise/data-room/UsageMeter";
import s from "@/components/raise/data-room/data-room.module.css";
import { Kpis, PageHeader, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner, SoftWall } from "@/components/ui/SoftWall";
import { EmptyState, PageSkeleton } from "@/components/ui/States";
import { canUse, canView } from "@/lib/entitlements";
import { storedBytes } from "@/lib/files";
import { integer } from "@/lib/format";
import {
  ensureDefaultFolders,
  listAccess,
  listDataRoom,
  listGrants,
  listShareableInvestors,
} from "@/lib/raise/data-room";
import { MAX_FOLDERS, grantState } from "@/lib/raise/data-room-rules";
import { hasRole, requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "Data room" };

const DESCRIPTION =
  "Share financials, legal documents, your cap table and product material with investors. Each person confirms their email, every view is logged, and files carry their email as a watermark.";

const RECENT_ACTIVITY = 20;

async function DataRoom({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "founder") notFound();
  const workspaceId = ctx.workspace.id;

  if (!canView(ctx.access, "raise_crm")) {
    const [folders, investors] = await Promise.all([listDataRoom(workspaceId), listShareableInvestors(workspaceId)]);
    return (
      <>
        <PageHeader title="Data room" description={DESCRIPTION} />
        <SoftWall
          ctx={ctx}
          feature="raise_crm"
          title="Share diligence files, and see who reads them"
          description="Folders for financials, legal, cap table and product, shared per investor with a verified email, a watermark and a view log. Up to 2 GB."
          preview={<DataRoomPreview folders={folders} investors={investors} />}
        />
      </>
    );
  }

  const fullAccess = canUse(ctx.access, "raise_crm");
  const canEdit = fullAccess && hasRole(ctx, "member");
  // Revoking and re-sending stay available while read-only, so access can always be cut off.
  const canManage = hasRole(ctx, "member");

  let folders = await listDataRoom(workspaceId);
  if (folders.length === 0 && fullAccess) {
    await ensureDefaultFolders(workspaceId);
    folders = await listDataRoom(workspaceId);
  }
  const [grants, investors, usedBytes, recent] = await Promise.all([
    listGrants(workspaceId),
    listShareableInvestors(workspaceId),
    storedBytes(workspaceId, "data_room"),
    listAccess(workspaceId, { limit: RECENT_ACTIVITY }),
  ]);

  const now = new Date();
  const limitBytes = ctx.access.limits.dataRoomBytes;
  const remainingBytes = Math.max(0, limitBytes - usedBytes);
  const fileCount = folders.reduce((n, f) => n + f.files.length, 0);
  const folderOptions = folders.map((f) => ({ id: f.id, name: f.name }));
  const folderNames = new Map(folderOptions.map((f) => [f.id, f.name]));
  const order = folders.map((f) => f.id);

  return (
    <Stack>
      <PageHeader
        title="Data room"
        description={DESCRIPTION}
        actions={<ShareAccessButton slug={slug} folders={folderOptions} investors={investors} disabled={!canEdit} />}
      />
      <ReadOnlyBanner ctx={ctx} feature="raise_crm" />

      <Kpis
        items={[
          { label: "Files", value: integer(fileCount) },
          { label: "People with access", value: integer(grants.filter((g) => grantState(g, now) === "active").length) },
          { label: "Views", value: integer(grants.reduce((n, g) => n + g.views, 0)) },
          { label: "Downloads", value: integer(grants.reduce((n, g) => n + g.downloads, 0)) },
        ]}
      />
      <UsageMeter usedBytes={usedBytes} limitBytes={limitBytes} />

      <section className={s.section} aria-labelledby="folders-title">
        <div className={s.sectionHead}>
          <div>
            <h2 id="folders-title">Folders</h2>
            <p>Each person sees only the folders you share with them.</p>
          </div>
          <NewFolderButton slug={slug} disabled={!canEdit || folders.length >= MAX_FOLDERS} />
        </div>
        {folders.length === 0 ? (
          <EmptyState title="No folders">
            Your data room has no folders. Choose a plan in Billing to set it up and upload files.
          </EmptyState>
        ) : (
          folders.map((folder) => (
            <FolderCard
              key={folder.id}
              slug={slug}
              folder={folder}
              order={order}
              remainingBytes={remainingBytes}
              canEdit={canEdit}
            />
          ))
        )}
      </section>

      <section className={s.section} aria-labelledby="access-title">
        <div className={s.sectionHead}>
          <div>
            <h2 id="access-title">Who has access</h2>
            <p>Revoking takes effect at once, including for files already open.</p>
          </div>
        </div>
        {grants.length === 0 ? (
          <EmptyState
            title="Not shared with anyone yet"
            actions={<ShareAccessButton slug={slug} folders={folderOptions} investors={investors} disabled={!canEdit} />}
          >
            {fileCount === 0
              ? "Upload files to a folder, then share chosen folders with each investor."
              : "Share chosen folders with each investor. They confirm their email with a one-time code before seeing any file."}
          </EmptyState>
        ) : (
          <GrantsTable slug={slug} grants={grants} folderNames={folderNames} canManage={canManage} now={now} />
        )}
      </section>

      <section className={s.section} aria-labelledby="activity-title">
        <div className={s.sectionHead}>
          <div>
            <h2 id="activity-title">Recent activity</h2>
            <p>The latest views and downloads. Open a person or a file for its full history.</p>
          </div>
        </div>
        {recent.length === 0 ? (
          <EmptyState title="No views yet">
            Each time someone opens or downloads a file, it shows here with their verified email.
          </EmptyState>
        ) : (
          <AccessLog slug={slug} entries={recent} columns={{ recipient: true, file: true }} />
        )}
      </section>
    </Stack>
  );
}

export default function DataRoomPage({ params }: PageProps<"/w/[slug]/raise/data-room">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={4} />}>
      <DataRoom params={params} />
    </Suspense>
  );
}
