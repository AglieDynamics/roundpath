import Link from "next/link";
import { Skeleton } from "@/components/ui/States";
import ui from "@/components/ui/ui.module.css";
import { ViewerBrand } from "@/components/viewer/ViewerFrame";
import v from "@/components/viewer/viewer.module.css";
import { date, fileSize, integer } from "@/lib/format";
import type { RoomFile, RoomFolder } from "@/lib/raise/data-room-public";
import { FILE_KIND_LABEL, fileKind, opensInViewer } from "@/lib/raise/data-room-rules";
import { FileBadge } from "./FileBadge";
import { LeaveRoomButton } from "./LeaveRoomButton";
import s from "./room.module.css";

/** Brand bar for a verified viewer: who shared the room, and who is looking. */
function RoomBar({ slug, company, email }: { slug: string; company: string; email: string }) {
  return (
    <header className={v.bar}>
      <ViewerBrand company={company} />
      <div className={s.identity}>
        <span>Signed in as</span>
        <b title={email}>{email}</b>
        <LeaveRoomButton slug={slug} />
      </div>
    </header>
  );
}

/** The folders shared with a verified viewer, with what they can open or download. */
export function RoomView({
  slug,
  company,
  email,
  folders,
  allowDownload,
}: {
  slug: string;
  company: string;
  email: string;
  folders: RoomFolder[];
  allowDownload: boolean;
}) {
  const fileCount = folders.reduce((n, f) => n + f.files.length, 0);
  const hasDownloadOnly = folders.some((f) => f.files.some((file) => !opensInViewer(file.contentType)));

  return (
    <div className={v.frame}>
      <RoomBar slug={slug} company={company} email={email} />
      <main className={s.room}>
        <div className={s.head}>
          <h1>{company} data room</h1>
          <p>
            {company} sees which files you open and download. PDFs and images open here with your email as a watermark.
          </p>
          {!allowDownload && hasDownloadOnly ? (
            <p>
              {company} hasn’t allowed downloads, so spreadsheets, documents and presentations can’t be opened here. Ask
              them for a copy if you need one.
            </p>
          ) : null}
        </div>

        {fileCount === 0 ? (
          <p className={s.emptyFolder}>
            {company} hasn’t added files to the folders shared with you yet. Check back later, or ask them when the
            files will be ready.
          </p>
        ) : null}

        {folders.map((folder) => (
          <section key={folder.id} className={s.folder} aria-labelledby={`folder-${folder.id}`}>
            <div className={s.folderHead}>
              <h2 id={`folder-${folder.id}`}>{folder.name}</h2>
              <span className={`${s.count} num`}>
                {integer(folder.files.length)} {folder.files.length === 1 ? "file" : "files"}
              </span>
            </div>
            {folder.files.length > 0 ? (
              <ul className={s.files}>
                {folder.files.map((file) => (
                  <RoomFileRow key={file.id} slug={slug} file={file} allowDownload={allowDownload} />
                ))}
              </ul>
            ) : (
              <p className={s.emptyFolder}>No files in this folder yet.</p>
            )}
          </section>
        ))}
      </main>
    </div>
  );
}

function RoomFileRow({ slug, file, allowDownload }: { slug: string; file: RoomFile; allowDownload: boolean }) {
  const viewable = opensInViewer(file.contentType);
  const kind = fileKind(file.contentType);
  const viewHref = `/room/${slug}/files/${file.id}`;
  return (
    <li className={s.file}>
      <FileBadge contentType={file.contentType} />
      <div className={s.fileMain}>
        {viewable ? <Link href={viewHref}>{file.label}</Link> : <span>{file.label}</span>}
        <span className={`${s.meta} num`}>
          {kind ? `${FILE_KIND_LABEL[kind]} · ` : ""}
          {fileSize(file.sizeBytes)} · Added {date(file.createdAt)}
        </span>
      </div>
      <div className={s.fileActions}>
        {viewable ? (
          <Link href={viewHref} className={`${ui.btn} ${ui.secondary}`} aria-label={`View ${file.label}`}>
            View
          </Link>
        ) : null}
        {allowDownload ? (
          // A plain link: the download route is logged, so it must never be prefetched.
          <a
            href={`/room/${slug}/files/${file.id}/download`}
            className={`${ui.btn} ${ui.ghost}`}
            aria-label={`Download ${file.label}`}
          >
            Download
          </a>
        ) : viewable ? null : (
          <span className={s.off}>Downloads off</span>
        )}
      </div>
    </li>
  );
}

/** Loading placeholder shaped like the room: bar, heading and a folder of files. */
export function RoomSkeleton() {
  return (
    <div className={v.frame} role="status" aria-label="Loading data room">
      <header className={v.bar}>
        <Skeleton height={24} width={240} />
      </header>
      <div className={s.room}>
        <Skeleton height={32} width={280} />
        <Skeleton height={16} width="70%" />
        <Skeleton height={20} width={160} />
        <Skeleton height={180} />
      </div>
    </div>
  );
}

/** Loading placeholder for a file: bar, page area and page controls. */
export function RoomFileSkeleton() {
  return (
    <div className={v.shell} role="status" aria-label="Loading file">
      <header className={v.bar}>
        <Skeleton height={24} width={240} />
      </header>
      <div className={v.center}>
        <Skeleton height={320} width="min(640px, 90vw)" />
      </div>
      <div className={v.controls}>
        <Skeleton height={48} width={200} />
      </div>
    </div>
  );
}
