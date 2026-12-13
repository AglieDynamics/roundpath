import { ButtonLink } from "@/components/ui/Button";
import ui from "@/components/ui/ui.module.css";
import { ViewerFrame } from "@/components/viewer/ViewerFrame";
import { fileSize } from "@/lib/format";
import { FILE_KIND_LABEL, fileKind } from "@/lib/raise/data-room-rules";
import { FileBadge } from "./FileBadge";

/**
 * Spreadsheets, documents, presentations and CSVs can't be watermarked in the browser, so
 * they are download-only: offered when the grant allows downloads, explained when it doesn't.
 */
export function DownloadOnly({
  roomHref,
  company,
  label,
  contentType,
  sizeBytes,
  downloadHref,
}: {
  roomHref: string;
  company: string;
  label: string;
  contentType: string;
  sizeBytes: number;
  /** Present only when the grant allows downloads. */
  downloadHref: string | null;
}) {
  const kind = fileKind(contentType);
  const thisFile = kind ? `this ${FILE_KIND_LABEL[kind]} file` : "this file";
  return (
    <ViewerFrame company={company}>
      <FileBadge contentType={contentType} />
      <h1>{label}</h1>
      <p className="num">{fileSize(sizeBytes)}</p>
      {downloadHref ? (
        <>
          <p>
            You can’t open {thisFile} in the browser here. Download it to read it; {company} sees that you downloaded it.
          </p>
          {/* A plain link: the download route is logged, so it must never be prefetched. */}
          <a className={`${ui.btn} ${ui.primary}`} href={downloadHref}>
            Download
          </a>
        </>
      ) : (
        <p>
          {company} hasn’t allowed downloads, and {thisFile} can only be downloaded. Ask {company} for a copy if you need
          it.
        </p>
      )}
      <ButtonLink href={roomHref} variant="secondary">
        Back to the data room
      </ButtonLink>
    </ViewerFrame>
  );
}
