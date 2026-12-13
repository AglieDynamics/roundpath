"use client";

import { useState, useTransition } from "react";
import {
  createFolderAction,
  deleteFolderAction,
  removeFileAction,
  renameFileAction,
  renameFolderAction,
  reorderFoldersAction,
} from "@/app/(app)/w/[slug]/raise/data-room/actions";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Alert } from "@/components/ui/States";
import ui from "@/components/ui/ui.module.css";
import { FILE_LABEL_MAX, FOLDER_NAME_MAX, moveId } from "@/lib/raise/data-room-rules";
import { NameDialogButton } from "./NameDialog";
import s from "./data-room.module.css";

// ---------- folders ----------

export function NewFolderButton({ slug, disabled }: { slug: string; disabled: boolean }) {
  return (
    <NameDialogButton
      trigger={{ text: "New folder", variant: "secondary", disabled }}
      title="New folder"
      label="Folder name"
      field="name"
      maxLength={FOLDER_NAME_MAX}
      hint="For example “Customer contracts” or “Board minutes”."
      submitLabel="Create folder"
      pendingLabel="Creating…"
      onSubmit={(name) => createFolderAction(slug, { name })}
    />
  );
}

/**
 * Rename, move up or down (the keyboard-friendly way to reorder), and delete when the folder
 * is a custom one with no files.
 */
export function FolderControls({
  slug,
  folder,
  order,
  canDelete,
  disabled,
}: {
  slug: string;
  folder: { id: string; name: string };
  /** Every folder id in the current order. */
  order: string[];
  canDelete: boolean;
  disabled: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const index = order.indexOf(folder.id);

  const move = (direction: -1 | 1) =>
    start(async () => {
      const result = await reorderFoldersAction(slug, { folderIds: moveId(order, folder.id, direction) });
      setError(result.ok ? null : result.error);
    });

  return (
    <>
      <NameDialogButton
        trigger={{ text: "Rename", variant: "ghost", disabled, "aria-label": `Rename ${folder.name}` }}
        title="Rename folder"
        label="Folder name"
        field="name"
        defaultValue={folder.name}
        maxLength={FOLDER_NAME_MAX}
        submitLabel="Save name"
        pendingLabel="Saving…"
        onSubmit={(name) => renameFolderAction(slug, { folderId: folder.id, name })}
      />
      <button
        type="button"
        className={s.iconButton}
        onClick={() => move(-1)}
        disabled={disabled || pending || index <= 0}
        aria-label={`Move ${folder.name} up`}
      >
        <Arrow direction="up" />
      </button>
      <button
        type="button"
        className={s.iconButton}
        onClick={() => move(1)}
        disabled={disabled || pending || index < 0 || index >= order.length - 1}
        aria-label={`Move ${folder.name} down`}
      >
        <Arrow direction="down" />
      </button>
      {canDelete ? (
        <Button
          variant="danger"
          disabled={disabled || pending}
          aria-label={`Delete ${folder.name}`}
          onClick={() =>
            start(async () => {
              const result = await deleteFolderAction(slug, folder.id);
              setError(result.ok ? null : result.error);
            })
          }
        >
          Delete
        </Button>
      ) : null}
      {error ? (
        <span className={ui.error} role="alert">
          {error}
        </span>
      ) : null}
    </>
  );
}

function Arrow({ direction }: { direction: "up" | "down" }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={direction === "up" ? "M12 19V5M5 12l7-7 7 7" : "M12 5v14M19 12l-7 7-7-7"} />
    </svg>
  );
}

// ---------- files ----------

/** Rename and remove for one file. Removing asks once, since it deletes the stored file. */
export function FileControls({
  slug,
  file,
  disabled,
}: {
  slug: string;
  file: { id: string; label: string };
  disabled: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <NameDialogButton
        trigger={{ text: "Rename", variant: "ghost", disabled, "aria-label": `Rename ${file.label}` }}
        title="Rename file"
        label="Name investors see"
        field="label"
        defaultValue={file.label}
        maxLength={FILE_LABEL_MAX}
        submitLabel="Save name"
        pendingLabel="Saving…"
        onSubmit={(label) => renameFileAction(slug, { dataRoomFileId: file.id, label })}
      />
      <Button variant="ghost" disabled={disabled} onClick={() => setConfirming(true)} aria-label={`Remove ${file.label}`}>
        Remove
      </Button>
      <Dialog open={confirming} onClose={() => setConfirming(false)} title="Remove this file?">
        <RemoveFile slug={slug} file={file} onDone={() => setConfirming(false)} />
      </Dialog>
    </>
  );
}

function RemoveFile({ slug, file, onDone }: { slug: string; file: { id: string; label: string }; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className={s.form}>
      <p>
        <b>{file.label}</b> is deleted from storage and disappears for everyone you shared it with. Its view history goes
        with it. This can’t be undone.
      </p>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className={s.formActions}>
        <Button variant="secondary" onClick={onDone} disabled={pending}>
          Keep file
        </Button>
        <Button
          variant="danger"
          disabled={pending}
          aria-busy={pending}
          onClick={() =>
            start(async () => {
              const result = await removeFileAction(slug, file.id);
              if (result.ok) onDone();
              else setError(result.error);
            })
          }
        >
          {pending ? "Removing…" : "Remove file"}
        </Button>
      </div>
    </div>
  );
}
