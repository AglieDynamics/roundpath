"use client";

import Link from "next/link";
import { useId, useOptimistic, useState, useTransition, type KeyboardEvent } from "react";
import { setShortlistedAction } from "@/app/(site)/actions";
import { updateShortlistItemAction } from "@/app/(site)/shortlist/actions";
import { InvestorAvatar } from "@/components/site/InvestorAvatar";
import { AddToPipelineButton, SelectInvestor } from "@/components/site/Pipeline";
import { Button } from "@/components/ui/Button";
import {
  MAX_NOTE_LENGTH,
  SHORTLIST_STATUSES,
  SHORTLIST_STATUS_LABEL,
  type ShortlistStatus,
} from "@/lib/directory/shortlist-model";
import s from "./shortlist.module.css";

export type ShortlistRowData = {
  id: string;
  name: string;
  type: string;
  location: string | null;
  faviconUrl: string | null;
  status: ShortlistStatus;
  note: string | null;
  /** Fit against the saved Match profile, when there is one. */
  score: number | null;
};

function NoteField({ investorId, investorName, note }: { investorId: string; investorName: string; note: string | null }) {
  const id = useId();
  const [text, setText] = useState(note ?? "");
  const [savedText, setSavedText] = useState(note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const save = () => {
    if (text.trim() === savedText.trim()) return;
    const value = text;
    setError(null);
    startSaving(async () => {
      const result = await updateShortlistItemAction({ investorId, note: value });
      if (result.ok) setSavedText(value);
      else setError(result.error);
    });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      save();
    }
    if (e.key === "Escape") setText(savedText);
  };

  return (
    <div className={s.noteField}>
      <label htmlFor={`${id}-note`} className="visually-hidden">
        Note for {investorName}
      </label>
      <input
        id={`${id}-note`}
        className={s.input}
        value={text}
        maxLength={MAX_NOTE_LENGTH}
        placeholder="Warm intro via…"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={onKeyDown}
      />
      <span className={s.noteState} aria-live="polite">
        {saving ? "Saving…" : null}
      </span>
      {error ? (
        <span id={`${id}-error`} className={s.rowError} role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}

function ShortlistRow({ row, pipeline }: { row: ShortlistRowData; pipeline: boolean }) {
  const [status, setOptimisticStatus] = useOptimistic(row.status);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const changeStatus = (next: ShortlistStatus) => {
    setError(null);
    startTransition(async () => {
      setOptimisticStatus(next);
      const result = await updateShortlistItemAction({ investorId: row.id, status: next });
      if (!result.ok) setError(result.error);
    });
  };

  const remove = () => {
    setError(null);
    startTransition(async () => {
      const result = await setShortlistedAction({ investorId: row.id, saved: false });
      if (!result.ok) setError(result.error);
    });
  };

  return (
    <tr aria-busy={pending}>
      {pipeline ? (
        <td className={s.selectCell}>
          <SelectInvestor investorId={row.id} investorName={row.name} />
        </td>
      ) : null}
      <td data-label="Investor">
        <div className={s.investor}>
          <InvestorAvatar name={row.name} faviconUrl={row.faviconUrl} size="small" />
          <div>
            <Link href={`/directory/${row.id}`} className={s.name}>
              {row.name}
            </Link>
            <p className={s.meta}>{[row.type, row.location].filter(Boolean).join(" · ")}</p>
          </div>
        </div>
      </td>
      <td data-label="Fit" className="num">
        {row.score == null ? <span className={s.meta}>–</span> : <span className={s.score}>{row.score}</span>}
      </td>
      <td data-label="Status">
        <label className="visually-hidden" htmlFor={`status-${row.id}`}>
          Status for {row.name}
        </label>
        <select
          id={`status-${row.id}`}
          className={s.input}
          value={status}
          onChange={(e) => {
            const next = SHORTLIST_STATUSES.find((v) => v === e.target.value);
            if (next) changeStatus(next);
          }}
        >
          {SHORTLIST_STATUSES.map((v) => (
            <option key={v} value={v}>
              {SHORTLIST_STATUS_LABEL[v]}
            </option>
          ))}
        </select>
      </td>
      <td data-label="Notes">
        <NoteField investorId={row.id} investorName={row.name} note={row.note} />
      </td>
      <td className={s.rowActions}>
        {pipeline ? <AddToPipelineButton investorId={row.id} investorName={row.name} /> : null}
        <Button variant="danger" size="small" disabled={pending} onClick={remove}>
          Remove<span className="visually-hidden"> {row.name} from shortlist</span>
        </Button>
        {error ? (
          <span className={s.rowError} role="alert">
            {error}
          </span>
        ) : null}
      </td>
    </tr>
  );
}

/** The shortlist with status, notes and removal per investor. */
export function ShortlistTable({ rows, pipeline }: { rows: ShortlistRowData[]; pipeline: boolean }) {
  return (
    <div className={s.tableWrap}>
      <table className={s.table}>
        <caption className="visually-hidden">Your shortlist</caption>
        <thead>
          <tr>
            {pipeline ? (
              <th scope="col">
                <span className="visually-hidden">Select</span>
              </th>
            ) : null}
            <th scope="col">Investor</th>
            <th scope="col">Fit</th>
            <th scope="col">Status</th>
            <th scope="col">Notes</th>
            <th scope="col">
              <span className="visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <ShortlistRow key={row.id} row={row} pipeline={pipeline} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
