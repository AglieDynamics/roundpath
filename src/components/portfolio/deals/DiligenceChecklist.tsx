"use client";

import { useState, useTransition } from "react";
import {
  addDefaultChecklistAction,
  addDiligenceItemAction,
  moveDiligenceItemAction,
  removeDiligenceItemAction,
  renameDiligenceItemAction,
  saveDiligenceNoteAction,
  signDiligenceItemAction,
  unsignDiligenceItemAction,
} from "@/app/(app)/w/[slug]/portfolio/deals/[id]/actions";
import { Button } from "@/components/ui/Button";
import { TextAreaField, TextField } from "@/components/ui/Field";
import { Alert, EmptyState } from "@/components/ui/States";
import type { ActionResult } from "@/lib/action-result";
import { dateTime, integer } from "@/lib/format";
import type { DiligenceItem } from "@/lib/portfolio/deals";
import {
  canUnsign,
  DILIGENCE_LABEL_MAX,
  DILIGENCE_NOTE_MAX,
  diligenceProgress,
  isSigned,
  MAX_DILIGENCE_ITEMS,
} from "@/lib/portfolio/diligence-rules";
import type { MemberRole } from "@/lib/session";
import s from "./deals.module.css";

const Arrow = ({ up }: { up: boolean }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={up ? "m6 15 6-6 6 6" : "m6 9 6 6 6-6"} />
  </svg>
);

/**
 * The diligence checklist. A named person signs each item (who and when show); only the
 * signer or an owner can unsign. Items can be added, renamed, noted, reordered and removed.
 */
export function DiligenceChecklist({
  slug,
  dealId,
  items,
  userId,
  role,
  canEdit,
}: {
  slug: string;
  dealId: string;
  items: DiligenceItem[];
  userId: string;
  role: MemberRole;
  canEdit: boolean;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [newLabel, setNewLabel] = useState("");
  const [labelError, setLabelError] = useState<string | undefined>();
  const progress = diligenceProgress(items);

  function run(action: () => Promise<ActionResult>, onOk?: () => void) {
    setError(null);
    start(async () => {
      const r = await action();
      if (r.ok) onOk?.();
      else setError(r.error);
    });
  }

  const addForm = canEdit ? (
    <form
      className={s.addRow}
      onSubmit={(e) => {
        e.preventDefault();
        setLabelError(undefined);
        start(async () => {
          const r = await addDiligenceItemAction(slug, dealId, newLabel);
          if (r.ok) setNewLabel("");
          else if (r.fieldErrors?.label) setLabelError(r.fieldErrors.label);
          else setError(r.error);
        });
      }}
    >
      <TextField
        label="Add an item"
        name="label"
        id={`diligence-new-${dealId}`}
        maxLength={DILIGENCE_LABEL_MAX}
        placeholder="Reference call with a customer"
        value={newLabel}
        onChange={(e) => setNewLabel(e.target.value)}
        error={labelError}
        disabled={pending || items.length >= MAX_DILIGENCE_ITEMS}
      />
      <Button type="submit" variant="secondary" disabled={pending || newLabel.trim() === "" || items.length >= MAX_DILIGENCE_ITEMS}>
        Add
      </Button>
    </form>
  ) : null;

  if (items.length === 0) {
    return (
      <div className={s.stack}>
        {error ? <Alert tone="error">{error}</Alert> : null}
        <EmptyState
          title="No checklist on this deal"
          actions={
            canEdit ? (
              <Button disabled={pending} onClick={() => run(() => addDefaultChecklistAction(slug, dealId))}>
                Add the standard checklist
              </Button>
            ) : undefined
          }
        >
          The standard checklist covers the deck, a founder call, market, financial model, references, cap table and
          the IC memo.
        </EmptyState>
        {addForm}
      </div>
    );
  }

  return (
    <div className={s.stack}>
      <div className={s.progressHead}>
        <span className="num" role="status">
          {integer(progress.signed)} of {integer(progress.total)} signed
        </span>
        <span className={s.meter} aria-hidden="true">
          <i style={{ width: `${(progress.signed / progress.total) * 100}%` }} />
        </span>
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <ol className={s.checklist} aria-label="Diligence checklist">
        {items.map((item, index) => {
          const signed = isSigned(item);
          return (
            <li key={item.id} className={[s.item, signed ? s.signed : ""].filter(Boolean).join(" ")}>
              <span className={s.mark} aria-hidden="true">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m5 12 5 5L20 7" />
                </svg>
              </span>
              <div className={s.itemBody}>
                <span className={s.itemLabel}>
                  {item.label}
                  <span className="visually-hidden">{signed ? ", signed" : ", not signed"}</span>
                </span>
                {item.signedAt ? (
                  <span className={s.itemSigned}>
                    Signed by {item.signedByName ?? "a former member"} ·{" "}
                    <time dateTime={item.signedAt.toISOString()}>{dateTime(item.signedAt)}</time>
                  </span>
                ) : null}
                {item.note ? <p className={s.itemNote}>{item.note}</p> : null}
              </div>
              {canEdit ? (
                <div className={s.itemActions}>
                  {signed ? (
                    canUnsign(item, userId, role) ? (
                      <Button variant="secondary" disabled={pending} onClick={() => run(() => unsignDiligenceItemAction(slug, item.id))}>
                        Unsign
                      </Button>
                    ) : null
                  ) : (
                    <Button disabled={pending} onClick={() => run(() => signDiligenceItemAction(slug, item.id))}>
                      Sign
                    </Button>
                  )}
                  <button
                    type="button"
                    className={s.iconButton}
                    disabled={pending || index === 0}
                    onClick={() => run(() => moveDiligenceItemAction(slug, item.id, "up"))}
                    aria-label={`Move ${item.label} up`}
                  >
                    <Arrow up />
                  </button>
                  <button
                    type="button"
                    className={s.iconButton}
                    disabled={pending || index === items.length - 1}
                    onClick={() => run(() => moveDiligenceItemAction(slug, item.id, "down"))}
                    aria-label={`Move ${item.label} down`}
                  >
                    <Arrow up={false} />
                  </button>
                  <Button
                   
                    variant="ghost"
                    aria-expanded={editing === item.id}
                    aria-label={`Edit ${item.label}`}
                    onClick={() => setEditing(editing === item.id ? null : item.id)}
                  >
                    Edit
                  </Button>
                </div>
              ) : null}
              {canEdit && editing === item.id ? (
                <ItemEditor
                  item={item}
                  pending={pending}
                  onCancel={() => setEditing(null)}
                  onSave={(label, note) =>
                    run(async () => {
                      if (!signed && label !== item.label) {
                        const renamed = await renameDiligenceItemAction(slug, item.id, label);
                        if (!renamed.ok) return renamed;
                      }
                      return saveDiligenceNoteAction(slug, item.id, note);
                    }, () => setEditing(null))
                  }
                  onRemove={() => run(() => removeDiligenceItemAction(slug, item.id), () => setEditing(null))}
                />
              ) : null}
            </li>
          );
        })}
      </ol>
      {addForm}
    </div>
  );
}

function ItemEditor({
  item,
  pending,
  onCancel,
  onSave,
  onRemove,
}: {
  item: DiligenceItem;
  pending: boolean;
  onCancel: () => void;
  onSave: (label: string, note: string) => void;
  onRemove: () => void;
}) {
  const signed = isSigned(item);
  const [label, setLabel] = useState(item.label);
  const [note, setNote] = useState(item.note ?? "");

  return (
    <form
      className={s.itemEdit}
      aria-label={`Edit ${item.label}`}
      onSubmit={(e) => {
        e.preventDefault();
        onSave(label, note);
      }}
    >
      <TextField
        id={`diligence-label-${item.id}`}
        label="Item"
        name="label"
        maxLength={DILIGENCE_LABEL_MAX}
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        disabled={signed}
        hint={signed ? "Unsign the item to rename it." : undefined}
      />
      <TextAreaField
        id={`diligence-note-${item.id}`}
        label="Note"
        name="note"
        rows={3}
        maxLength={DILIGENCE_NOTE_MAX}
        placeholder="What was checked, and where the evidence is"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <div className={s.formFoot}>
        {!signed ? (
          <Button variant="danger" disabled={pending} onClick={onRemove}>
            Remove item
          </Button>
        ) : null}
        <Button variant="secondary" disabled={pending} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          Save
        </Button>
      </div>
    </form>
  );
}
