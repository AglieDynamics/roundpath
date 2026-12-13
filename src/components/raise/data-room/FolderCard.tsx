import Link from "next/link";
import { FileBadge } from "@/components/room/FileBadge";
import { Card } from "@/components/ui/Layout";
import ui from "@/components/ui/ui.module.css";
import { date, fileSize, integer } from "@/lib/format";
import type { DataRoomFile, DataRoomFolder } from "@/lib/raise/data-room";
import { canDeleteFolder, type FolderKind } from "@/lib/raise/data-room-rules";
import { fileHref } from "./AccessLog";
import { FileControls, FolderControls } from "./FolderControls";
import { UploadFilesButton } from "./UploadFiles";
import s from "./data-room.module.css";

const EMPTY_HINT: Record<FolderKind, string> = {
  financials: "Add your P&L, budget, financial model and bank statements.",
  legal: "Add incorporation documents, key contracts and IP assignments.",
  cap_table: "Add your current cap table, option pool and SAFEs or notes.",
  product: "Add demos, roadmaps, metrics dashboards and screenshots.",
  other: "Add the files you want to share in this folder.",
};

/** One folder: its controls, an upload button and the files in it with how often they were opened. */
export function FolderCard({
  slug,
  folder,
  order,
  remainingBytes,
  canEdit,
}: {
  slug: string;
  folder: DataRoomFolder;
  order: string[];
  remainingBytes: number;
  canEdit: boolean;
}) {
  const totalBytes = folder.files.reduce((n, f) => n + f.sizeBytes, 0);
  const headingId = `folder-${folder.id}`;
  return (
    <Card className={s.folder}>
      <div className={s.folderHead}>
        <div className={s.folderTitle}>
          <h3 id={headingId}>{folder.name}</h3>
          <span className={`${s.small} num`}>
            {folder.files.length === 0
              ? "Empty"
              : `${integer(folder.files.length)} ${folder.files.length === 1 ? "file" : "files"} · ${fileSize(totalBytes)}`}
          </span>
        </div>
        <div className={s.folderActions}>
          <UploadFilesButton
            slug={slug}
            folderId={folder.id}
            folderName={folder.name}
            remainingBytes={remainingBytes}
            disabled={!canEdit || remainingBytes <= 0}
          />
          <FolderControls
            slug={slug}
            folder={{ id: folder.id, name: folder.name }}
            order={order}
            canDelete={canDeleteFolder({ kind: folder.kind, fileCount: folder.files.length })}
            disabled={!canEdit}
          />
        </div>
      </div>
      {folder.files.length > 0 ? (
        <FilesTable slug={slug} files={folder.files} canEdit={canEdit} labelledBy={headingId} />
      ) : (
        <p className={s.emptyFolder}>{EMPTY_HINT[folder.kind]}</p>
      )}
    </Card>
  );
}

function FilesTable({
  slug,
  files,
  canEdit,
  labelledBy,
}: {
  slug: string;
  files: DataRoomFile[];
  canEdit: boolean;
  labelledBy: string;
}) {
  return (
    <div className={ui.tableWrap}>
      <table className={ui.table} aria-labelledby={labelledBy}>
        <thead>
          <tr>
            <th scope="col">File</th>
            <th scope="col" className="num">
              Size
            </th>
            <th scope="col">Added</th>
            <th scope="col" className="num">
              Views
            </th>
            <th scope="col" className="num">
              Downloads
            </th>
            <th scope="col">
              <span className="visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {files.map((file) => (
            <tr key={file.id}>
              <td>
                <div className={s.fileCell}>
                  <FileBadge contentType={file.contentType} />
                  <div className={s.cellText}>
                    <Link href={fileHref(slug, file.id)}>{file.label}</Link>
                    <span>{file.filename}</span>
                  </div>
                </div>
              </td>
              <td className="num">{fileSize(file.sizeBytes)}</td>
              <td>{date(file.createdAt)}</td>
              <td className="num">{integer(file.stats.views)}</td>
              <td className="num">{integer(file.stats.downloads)}</td>
              <td>
                <div className={s.rowActions}>
                  {/* A plain link: the file route is audited, so it must never be prefetched. */}
                  <a
                    className={`${ui.btn} ${ui.ghost}`}
                    href={`/api/files/${file.fileId}`}
                    target="_blank"
                    rel="noopener"
                    aria-label={`Open ${file.label}`}
                  >
                    Open
                  </a>
                  <FileControls slug={slug} file={{ id: file.id, label: file.label }} disabled={!canEdit} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
