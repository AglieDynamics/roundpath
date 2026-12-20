"use client";

import { useEffect, useState, useTransition } from "react";
import { saveMemoAction } from "@/app/(app)/w/[slug]/portfolio/deals/[id]/actions";
import { Button } from "@/components/ui/Button";
import { TextAreaField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import ui from "@/components/ui/ui.module.css";
import { dateTime } from "@/lib/format";
import type { IcMemo } from "@/lib/portfolio/deals";
import { IC_MEMO_MAX, MEMO_FORMATS, type MemoFormat } from "@/lib/portfolio/ic-memo";
import s from "./deals.module.css";

const FORMAT_LABEL: Record<MemoFormat, string> = { pdf: "Export PDF", docx: "Export Word" };

/**
 * Drafts the IC memo in the app. A new memo starts from a template with the deal's facts.
 * Exports use the saved text plus the diligence sign-off.
 */
export function IcMemoEditor({
  slug,
  dealId,
  memo,
  template,
  canEdit,
}: {
  slug: string;
  dealId: string;
  memo: IcMemo | null;
  template: string;
  canEdit: boolean;
}) {
  const saved = memo?.body ?? null;
  const [body, setBody] = useState(saved ?? template);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const canSave = saved === null || body !== saved;
  const unsavedEdits = canEdit && saved !== null && body !== saved;

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    if (!unsavedEdits) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsavedEdits]);

  const status = !memo
    ? "Not saved yet. This draft starts from a template with the deal’s facts."
    : unsavedEdits
      ? "Unsaved changes. Exports use the last saved version."
      : `Saved ${dateTime(memo.updatedAt)}${memo.updatedByName ? ` by ${memo.updatedByName}` : ""}.`;

  return (
    <form
      className={s.stack}
      aria-label="IC memo"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await saveMemoAction(slug, dealId, body);
          if (!r.ok) setError(r.error);
        });
      }}
    >
      <div className={s.memoHead}>
        <p className={s.muted} role="status">
          {status}
        </p>
        {memo ? (
          <div className={ui.actions}>
            {MEMO_FORMATS.map((format) => (
              <a key={format} href={`/w/${slug}/portfolio/deals/${dealId}/memo/${format}`} download className={`${ui.btn} ${ui.secondary}`}>
                {FORMAT_LABEL[format]}
              </a>
            ))}
          </div>
        ) : null}
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <TextAreaField
        id={`memo-${dealId}`}
        label="Memo"
        name="body"
        rows={18}
        maxLength={IC_MEMO_MAX}
        value={body}
        readOnly={!canEdit}
        onChange={(e) => setBody(e.target.value)}
        hint="Start a line with # for the title, ## for a section and - for a bullet. Blank lines separate paragraphs."
      />
      {canEdit ? (
        <div className={s.formFoot}>
          <Button type="submit" disabled={pending || !canSave}>
            {pending ? "Saving…" : saved === null ? "Save memo" : "Save changes"}
          </Button>
        </div>
      ) : null}
    </form>
  );
}
