import { FILE_KIND_BADGE, FILE_KIND_LABEL, fileKind } from "@/lib/raise/data-room-rules";
import s from "./room.module.css";

/** The file's type as a small tinted tag ("PDF", "XLSX"); its full name is read out to screen readers. */
export function FileBadge({ contentType }: { contentType: string }) {
  const kind = fileKind(contentType);
  return (
    <span className={s.badge} data-kind={kind ?? undefined}>
      <span aria-hidden="true">{kind ? FILE_KIND_BADGE[kind] : "FILE"}</span>
      <span className="visually-hidden">{kind ? FILE_KIND_LABEL[kind] : "File"}</span>
    </span>
  );
}
