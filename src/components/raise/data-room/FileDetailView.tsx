import Link from "next/link";
import { LinkStatePill } from "@/components/raise/decks/DeckLinks";
import { FileBadge } from "@/components/room/FileBadge";
import { ButtonLink } from "@/components/ui/Button";
import { Card, Kpis, PageHeader, Stack } from "@/components/ui/Layout";
import { EmptyState } from "@/components/ui/States";
import ui from "@/components/ui/ui.module.css";
import { DASH, date, fileSize, integer, relativeDays } from "@/lib/format";
import type { AccessEntry, DataRoomFileDetail, GrantSummary } from "@/lib/raise/data-room";
import { FILE_KIND_LABEL, fileKind, grantState, opensInViewer } from "@/lib/raise/data-room-rules";
import { AccessLog } from "./AccessLog";
import { LastAccess, grantHref, grantOptionsSummary } from "./GrantsTable";
import s from "./data-room.module.css";

/** One file: who can open it now, and every view and download with the verified email. */
export function FileDetailView({
  slug,
  file,
  grants,
  entries,
  now,
}: {
  slug: string;
  file: DataRoomFileDetail;
  /** Grants that cover the file's folder, live or not. */
  grants: GrantSummary[];
  entries: AccessEntry[];
  now: Date;
}) {
  const kind = fileKind(file.contentType);
  const people = new Set(entries.map((e) => e.viewerEmail)).size;
  const active = grants.filter((g) => grantState(g, now) === "active");

  return (
    <Stack>
      <PageHeader
        title={file.label}
        description={`${file.folderName} · ${kind ? FILE_KIND_LABEL[kind] : "File"} · ${fileSize(file.sizeBytes)} · Added ${date(file.createdAt)}`}
        actions={
          <>
            <ButtonLink href={`/w/${slug}/raise/data-room`} variant="ghost">
              Data room
            </ButtonLink>
            {/* A plain link: the file route is audited, so it must never be prefetched. */}
            <a className={`${ui.btn} ${ui.secondary}`} href={`/api/files/${file.fileId}`} target="_blank" rel="noopener">
              Open file
            </a>
          </>
        }
      />

      <Kpis
        items={[
          { label: "Views", value: integer(file.stats.views) },
          { label: "Downloads", value: integer(file.stats.downloads) },
          { label: "People", value: integer(people) },
          { label: "Last opened", value: file.stats.lastAccessAt ? relativeDays(file.stats.lastAccessAt, now) : DASH },
        ]}
      />

      <div className={s.split}>
        <Card title="Who can open it">
          <Stack tight>
            <div className={s.pills}>
              <FileBadge contentType={file.contentType} />
              <span className={s.small}>
                {opensInViewer(file.contentType)
                  ? "Opens in the browser with the viewer’s email as a watermark."
                  : "Can only be downloaded, by people whose access allows downloads."}
              </span>
            </div>
            {active.length === 0 ? (
              <p className={s.muted}>Nobody has access to {file.folderName} right now.</p>
            ) : (
              <ul className={s.grants}>
                {active.map((grant) => (
                  <li key={grant.id}>
                    <span className={s.grantHead}>
                      <Link href={grantHref(slug, grant.id)}>{grant.recipient}</Link>
                      <LinkStatePill state="active" />
                    </span>
                    <span className={s.small}>
                      {grantOptionsSummary(grant)} · <LastAccess at={grant.lastAccessAt} now={now} label="Last access" />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Stack>
        </Card>

        <Card title="Views and downloads">
          {entries.length === 0 ? (
            <EmptyState title="Not opened yet">
              Each view and download shows here with the person’s verified email and the time.
            </EmptyState>
          ) : (
            <AccessLog slug={slug} entries={entries} columns={{ recipient: true, file: false }} />
          )}
        </Card>
      </div>
    </Stack>
  );
}
