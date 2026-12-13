"use client";

import { useEffect, useRef, useState } from "react";
import {
  beginDataRoomUploadAction,
  discardDataRoomUploadAction,
  finishDataRoomUploadAction,
} from "@/app/(app)/w/[slug]/raise/data-room/actions";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import { fileSize, percent } from "@/lib/format";
import { dataRoomContentType, fitsQuota, labelFromFilename, type DataRoomContentType } from "@/lib/raise/data-room-rules";
import { UPLOAD_RULES } from "@/lib/upload-rules";
import s from "./data-room.module.css";

const RULE = UPLOAD_RULES.data_room;
const ACCEPT = ".pdf,.xlsx,.docx,.pptx,.csv,.png,.jpg,.jpeg";

export function UploadFilesButton({
  slug,
  folderId,
  folderName,
  remainingBytes,
  disabled,
}: {
  slug: string;
  folderId: string;
  folderName: string;
  remainingBytes: number;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)} disabled={disabled} aria-label={`Upload files to ${folderName}`}>
        Upload
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Upload to ${folderName}`}>
        <UploadForm slug={slug} folderId={folderId} remainingBytes={remainingBytes} onDone={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

type Item = {
  key: string;
  file: File;
  contentType: DataRoomContentType | null;
  status: "ready" | "invalid" | "uploading" | "checking" | "done" | "failed";
  progress: number;
  message: string | null;
};

class StorageRejected extends Error {}

/** PUTs the file to the presigned URL, reporting real upload progress (0..1). */
function putToStorage(
  url: string,
  file: File,
  contentType: string,
  onProgress: (ratio: number) => void,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new StorageRejected(`Storage answered ${xhr.status}`)));
    xhr.onerror = () => reject(new StorageRejected("Network error"));
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
    signal.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(file);
  });
}

function toItem(file: File, index: number): Item {
  const contentType = dataRoomContentType(file);
  const problem = !contentType
    ? `Use ${RULE.label}.`
    : file.size === 0
      ? "This file is empty."
      : file.size > RULE.maxBytes
        ? `Too large. Use ${RULE.label}.`
        : null;
  return {
    key: `${index}:${file.name}:${file.size}:${file.lastModified}`,
    file,
    contentType,
    status: problem ? "invalid" : "ready",
    progress: 0,
    message: problem,
  };
}

const STATUS_TEXT: Partial<Record<Item["status"], string>> = {
  ready: "Ready to upload",
  checking: "Checking the file…",
  done: "Uploaded",
};

/**
 * Uploads one or more files into a folder, one at a time: each goes straight to storage with
 * real progress, then the server checks it and files it. Failures stay listed with the reason.
 */
function UploadForm({
  slug,
  folderId,
  remainingBytes,
  onDone,
}: {
  slug: string;
  folderId: string;
  remainingBytes: number;
  onDone: () => void;
}) {
  const [items, setItems] = useState<Item[]>([]);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const abort = useRef<AbortController | null>(null);

  // Closing the dialog cancels an upload in flight.
  useEffect(() => () => abort.current?.abort(), []);

  const update = (key: string, patch: Partial<Item>) =>
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));

  const uploadable = items.filter((i) => i.status === "ready");
  const selectedBytes = uploadable.reduce((n, i) => n + i.file.size, 0);
  const overQuota = !fitsQuota(0, selectedBytes, remainingBytes);

  const run = async () => {
    setRunning(true);
    let failures = 0;
    for (const item of uploadable) {
      const { contentType } = item;
      if (!contentType) continue;
      update(item.key, { status: "uploading", progress: 0, message: null });
      const begun = await beginDataRoomUploadAction(slug, {
        folderId,
        filename: item.file.name,
        contentType,
        sizeBytes: item.file.size,
      });
      if (!begun.ok) {
        failures++;
        update(item.key, { status: "failed", message: begun.error });
        continue;
      }

      const controller = new AbortController();
      abort.current = controller;
      try {
        await putToStorage(begun.data.uploadUrl, item.file, contentType, (progress) => update(item.key, { progress }), controller.signal);
      } catch (error) {
        await discardDataRoomUploadAction(slug, begun.data.fileId);
        if (error instanceof DOMException && error.name === "AbortError") return;
        failures++;
        update(item.key, { status: "failed", message: "The upload didn’t finish. Check your connection and try again." });
        continue;
      } finally {
        abort.current = null;
      }

      update(item.key, { status: "checking", progress: 1 });
      const filed = await finishDataRoomUploadAction(slug, {
        folderId,
        fileId: begun.data.fileId,
        label: labelFromFilename(item.file.name),
      });
      if (filed.ok) {
        update(item.key, { status: "done" });
      } else {
        failures++;
        update(item.key, { status: "failed", message: filed.error });
      }
    }
    setRunning(false);
    if (failures === 0) onDone();
    else setFinished(true);
  };

  return (
    <form
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        if (uploadable.length > 0 && !overQuota) void run();
      }}
    >
      <TextField
        label="Files"
        name="files"
        type="file"
        multiple
        accept={ACCEPT}
        hint={`${RULE.label}. ${fileSize(remainingBytes)} free.`}
        disabled={running || finished}
        onChange={(e) => setItems(Array.from(e.currentTarget.files ?? [], toItem))}
      />

      {overQuota ? (
        <Alert tone="error">
          These files need {fileSize(selectedBytes)} and {fileSize(remainingBytes)} is free. Choose fewer files, or remove
          files you no longer share.
        </Alert>
      ) : null}

      {items.length > 0 ? (
        <ul className={s.uploads} aria-label="Selected files">
          {items.map((item) => (
            <li key={item.key} className={s.upload}>
              <div className={s.uploadHead}>
                <b>{item.file.name}</b>
                <span className="num">{fileSize(item.file.size)}</span>
              </div>
              {item.status === "uploading" ? (
                <>
                  <span className={`${s.uploadStatus} num`} role="status">
                    Uploading… {percent(item.progress, { ratio: true, digits: 0 })}
                  </span>
                  <div
                    className={s.track}
                    role="progressbar"
                    aria-label={`Upload progress for ${item.file.name}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(item.progress * 100)}
                  >
                    <i style={{ width: `${Math.round(item.progress * 100)}%` }} />
                  </div>
                </>
              ) : (
                <span
                  className={s.uploadStatus}
                  data-tone={item.status === "failed" || item.status === "invalid" ? "error" : item.status === "done" ? "ok" : undefined}
                  role={item.status === "failed" ? "alert" : undefined}
                >
                  {item.message ?? STATUS_TEXT[item.status]}
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {finished ? (
        <Alert tone="warn">Some files weren’t uploaded. The reasons are listed above; the rest are in the folder.</Alert>
      ) : null}

      <div className={s.formActions}>
        {finished ? (
          <Button onClick={onDone}>Done</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onDone}>
              Cancel
            </Button>
            <Button type="submit" disabled={running || uploadable.length === 0 || overQuota} aria-busy={running}>
              {running
                ? "Uploading…"
                : uploadable.length > 1
                  ? `Upload ${uploadable.length} files`
                  : "Upload file"}
            </Button>
          </>
        )}
      </div>
    </form>
  );
}
