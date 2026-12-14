"use client";

import { useRef, useState } from "react";
import { saveTemplateAction } from "@/app/(app)/w/[slug]/portfolio/reports/actions";
import { useActionForm } from "@/components/portfolio/positions/use-action-form";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { Button } from "@/components/ui/Button";
import { TextAreaField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import {
  DEFAULT_TEMPLATES,
  TEMPLATE_MAX_LENGTH,
  placeholdersFor,
  renderTemplate,
  toBlocks,
  unknownPlaceholders,
  type ReportFigures,
  type ReportKind,
} from "@/lib/lp/template";
import { ReportBlocks } from "./ReportBlocks";
import s from "./lp.module.css";

/**
 * Edits one report template with a live preview filled from the workspace's own figures.
 * Placeholders insert at the cursor; unknown ones are flagged and block saving.
 */
export function TemplateEditor({
  slug,
  kind,
  initialBody,
  saved,
  preview,
  disabled,
}: {
  slug: string;
  kind: ReportKind;
  initialBody: string;
  /** Whether the workspace has saved its own text; until then saving the default makes it theirs. */
  saved: boolean;
  /** Real figures to preview with, and what they are; null when the workspace has nothing to fill them from yet. */
  preview: { figures: ReportFigures; label: string } | null;
  disabled: boolean;
}) {
  const { pending, failure, errors, run } = useActionForm();
  const [body, setBody] = useState(initialBody);
  const [savedBody, setSavedBody] = useState(initialBody);
  const [hasSaved, setHasSaved] = useState(saved);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const unknown = unknownPlaceholders(kind, body);
  const dirty = body !== savedBody;
  const canSave = dirty || !hasSaved;
  const rendered = preview ? renderTemplate(kind, body, preview.figures) : null;

  const insert = (name: string) => {
    const el = textarea.current;
    const token = `{{${name}}}`;
    if (!el) {
      setBody((b) => b + token);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const next = body.slice(0, start) + token + body.slice(end);
    setBody(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  return (
    <form
      className={hs.form}
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => saveTemplateAction(slug, { kind, body }),
          () => {
            setSavedBody(body);
            setHasSaved(true);
          },
        );
      }}
    >
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}
      {unknown.length > 0 ? (
        <Alert tone="warn" title="Unknown placeholders">
          {unknown.map((name) => `{{${name}}}`).join(", ")} {unknown.length === 1 ? "isn’t" : "aren’t"} available in this template. Fix or
          remove {unknown.length === 1 ? "it" : "them"} to save; they’d otherwise print as written.
        </Alert>
      ) : null}
      <div className={s.editor}>
        <div className={s.editorPane}>
          <TextAreaField
            ref={textarea}
            label="Template"
            name="body"
            value={body}
            maxLength={TEMPLATE_MAX_LENGTH}
            spellCheck
            onChange={(e) => setBody(e.currentTarget.value)}
            hint="“## ” starts a heading, “- ” a bullet, a blank line a new paragraph."
            error={errors.body}
            disabled={disabled}
          />
          <div className={hs.formActions}>
            <Button variant="ghost" disabled={disabled || body === DEFAULT_TEMPLATES[kind]} onClick={() => setBody(DEFAULT_TEMPLATES[kind])}>
              Restore default text
            </Button>
            <Button type="submit" disabled={disabled || pending || unknown.length > 0 || !canSave} aria-busy={pending}>
              {pending ? "Saving…" : canSave ? "Save template" : "Saved"}
            </Button>
          </div>
          <h3 className={s.subhead} id={`placeholders-${kind}`}>
            Placeholders
          </h3>
          <ul className={s.placeholders} aria-labelledby={`placeholders-${kind}`}>
            {placeholdersFor(kind).map((p) => (
              <li key={p.name}>
                <button type="button" onClick={() => insert(p.name)} disabled={disabled} aria-label={`Insert {{${p.name}}}: ${p.description}`}>
                  <code>{`{{${p.name}}}`}</code>
                  <span>{p.description}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className={s.editorPane}>
          <div className={s.previewHead}>
            <b>Preview</b>
            <span>{preview ? preview.label : "No figures yet"}</span>
          </div>
          <div className={s.paper}>
            {rendered ? (
              <ReportBlocks blocks={toBlocks(rendered.text)} label="Template preview" />
            ) : (
              <p className={hs.muted}>
                {kind === "capital_account"
                  ? "Add a vehicle and an LP with a commitment to preview a statement with real figures."
                  : "Add a vehicle to preview the letter with your figures."}
              </p>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}
