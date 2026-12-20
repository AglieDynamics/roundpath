"use client";

import { useState, useTransition } from "react";
import { savePitchFormAction } from "@/app/(app)/w/[slug]/settings/pitch-form/actions";
import { Button } from "@/components/ui/Button";
import { Checkbox, TextAreaField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { FieldErrors } from "@/lib/action-result";
import type { FormQuestion } from "@/lib/intake/fields";
import {
  DEFAULT_ACCENT,
  FORM_INTRO_MAX,
  FORM_SLUG_MAX,
  FORM_TITLE_MAX,
  MAX_QUESTIONS,
  QUESTION_LABEL_MAX,
  accentTextColor,
  contrastRatio,
  newQuestionId,
} from "@/lib/intake/form-rules";
import s from "./form-settings.module.css";

export type PitchFormInitial = {
  slug: string;
  title: string;
  intro: string;
  accentColor: string;
  questions: FormQuestion[];
  shareScorecardWithFounder: boolean;
  active: boolean;
};

type Result = { ok: true } | { ok: false; error: string; fieldErrors: FieldErrors };

const HEX = /^#[0-9a-f]{6}$/i;

function move<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
}

export function PitchFormSettingsForm({
  slug,
  appUrl,
  investorName,
  initial,
  locked,
}: {
  slug: string;
  appUrl: string;
  investorName: string;
  initial: PitchFormInitial;
  /** Why the form can't be changed (viewer role, read-only workspace), or null when it can. */
  locked: string | null;
}) {
  const [formSlug, setFormSlug] = useState(initial.slug);
  const [title, setTitle] = useState(initial.title);
  const [intro, setIntro] = useState(initial.intro);
  const [accent, setAccent] = useState(initial.accentColor);
  const [questions, setQuestions] = useState<FormQuestion[]>(initial.questions);
  const [shareScorecard, setShareScorecard] = useState(initial.shareScorecardWithFounder);
  const [active, setActive] = useState(initial.active);
  const [result, setResult] = useState<Result | null>(null);
  const [pending, start] = useTransition();
  const errors = result && !result.ok ? result.fieldErrors : {};
  const disabled = locked !== null || pending;

  const validAccent = HEX.test(accent) ? accent.toLowerCase() : null;
  const ink = validAccent ? accentTextColor(validAccent) : null;

  const updateQuestion = (index: number, change: Partial<FormQuestion>) =>
    setQuestions((current) => current.map((q, i) => (i === index ? { ...q, ...change } : q)));

  return (
    <form
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const saved = await savePitchFormAction(slug, {
            slug: formSlug,
            title,
            intro,
            accentColor: accent,
            questions,
            shareScorecardWithFounder: shareScorecard,
            active,
          });
          setResult(saved.ok ? { ok: true } : { ok: false, error: saved.error, fieldErrors: saved.fieldErrors ?? {} });
          if (saved.ok) setFormSlug(saved.data.slug);
        });
      }}
    >
      {result && !result.ok ? <Alert tone="error">{result.error}</Alert> : null}
      {result?.ok ? <Alert tone="ok">Pitch form saved.</Alert> : null}

      <fieldset className={s.block} disabled={disabled}>
        <legend>Page</legend>
        <TextField
          label="Link"
          name="slug"
          className={s.narrow}
          value={formSlug}
          maxLength={FORM_SLUG_MAX}
          autoComplete="off"
          spellCheck={false}
          error={errors.slug}
          hint={<span className="num">{`${appUrl}/apply/${formSlug || "…"}`}</span>}
          onChange={(e) => setFormSlug(e.currentTarget.value)}
        />
        <TextField
          label="Title"
          name="title"
          className={s.narrow}
          value={title}
          maxLength={FORM_TITLE_MAX}
          error={errors.title}
          onChange={(e) => setTitle(e.currentTarget.value)}
        />
        <TextAreaField
          label="Introduction (optional)"
          name="intro"
          value={intro}
          maxLength={FORM_INTRO_MAX}
          rows={4}
          hint="What you invest in and what happens after someone applies."
          error={errors.intro}
          onChange={(e) => setIntro(e.currentTarget.value)}
        />
        <div className={s.accentRow}>
          <label className={s.swatch}>
            Accent colour
            <input
              type="color"
              value={validAccent ?? DEFAULT_ACCENT}
              onChange={(e) => setAccent(e.currentTarget.value)}
            />
          </label>
          <TextField
            label="Hex code"
            name="accentColor"
            className={s.hex}
            value={accent}
            placeholder={DEFAULT_ACCENT}
            maxLength={7}
            autoComplete="off"
            spellCheck={false}
            error={errors.accentColor}
            onChange={(e) => setAccent(e.currentTarget.value.trim())}
          />
          {/* While no colour is set the form already uses RoundPath's, so say so instead of a faded, disabled button. */}
          {accent === "" ? (
            <span className={s.accentNote}>Using RoundPath colours</span>
          ) : (
            <Button variant="ghost" onClick={() => setAccent("")} disabled={disabled}>
              Use RoundPath colours
            </Button>
          )}
        </div>
        <p className={s.preview}>
          {/* The investor's colour and the text colour computed for it: the only inline style here. */}
          <span className={s.previewButton} style={validAccent && ink ? { background: validAccent, color: ink } : undefined}>
            Send to {investorName}
          </span>
          <span className="num">
            {validAccent && ink
              ? `${ink === "#ffffff" ? "White" : "Navy"} text, contrast ${contrastRatio(validAccent, ink).toFixed(1)}:1`
              : "RoundPath gradient"}
          </span>
        </p>
      </fieldset>

      <fieldset className={s.block} disabled={disabled}>
        <legend>Your questions</legend>
        <p className={s.muted}>
          Asked after the standard fields (company, stage, round, sectors, country, founder and deck). Founders see each one before they
          agree to share. Up to {MAX_QUESTIONS}.
        </p>
        {questions.length > 0 ? (
          <ol className={s.questions}>
            {questions.map((q, i) => (
              <li key={q.id} className={s.question}>
                <TextField
                  label={`Question ${i + 1}`}
                  name={`questions.${i}.label`}
                  value={q.label}
                  maxLength={QUESTION_LABEL_MAX}
                  error={errors[`questions.${i}.label`]}
                  onChange={(e) => updateQuestion(i, { label: e.currentTarget.value })}
                />
                <div className={s.tools}>
                  <Checkbox label="Required" checked={q.required} onChange={(e) => updateQuestion(i, { required: e.currentTarget.checked })} />
                  <Button
                    variant="ghost"
                    size="small"
                    disabled={disabled || i === 0}
                    aria-label={`Move question ${i + 1} up`}
                    onClick={() => setQuestions((current) => move(current, i, i - 1))}
                  >
                    Move up
                  </Button>
                  <Button
                    variant="ghost"
                    size="small"
                    disabled={disabled || i === questions.length - 1}
                    aria-label={`Move question ${i + 1} down`}
                    onClick={() => setQuestions((current) => move(current, i, i + 1))}
                  >
                    Move down
                  </Button>
                  <Button
                    variant="danger"
                    size="small"
                    aria-label={`Remove question ${i + 1}`}
                    onClick={() => setQuestions((current) => current.filter((_, j) => j !== i))}
                  >
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ol>
        ) : null}
        {errors.questions ? <Alert tone="error">{errors.questions}</Alert> : null}
        <div>
          <Button
            variant="secondary"
            disabled={disabled || questions.length >= MAX_QUESTIONS}
            onClick={() => setQuestions((current) => [...current, { id: newQuestionId(), label: "", required: false }])}
          >
            Add a question
          </Button>
        </div>
      </fieldset>

      <fieldset className={s.block} disabled={disabled}>
        <legend>Founders</legend>
        <div className={s.toggle}>
          <Checkbox
            label="Share the deck scorecard with the founder"
            checked={shareScorecard}
            aria-describedby="share-scorecard-help"
            onChange={(e) => setShareScorecard(e.currentTarget.checked)}
          />
          <p id="share-scorecard-help">
            When an application’s scorecard is ready, the founder gets an email with a private link to it. They see the scorecard
            alone, labelled as not reviewed by a person: never your fit score, notes or decisions. Applies to applications through
            this form, and the form tells founders before they apply.
          </p>
        </div>
      </fieldset>

      <fieldset className={s.block} disabled={disabled}>
        <legend>Availability</legend>
        <div className={s.toggle}>
          <Checkbox label="Take applications" checked={active} onChange={(e) => setActive(e.currentTarget.checked)} />
          <p>When off, the link and the embed say the form isn’t available.</p>
        </div>
      </fieldset>

      <div className={s.formActions}>
        <Button type="submit" disabled={disabled} aria-busy={pending}>
          {pending ? "Saving…" : "Save pitch form"}
        </Button>
        {locked ? <span className={s.muted}>{locked}</span> : null}
      </div>
    </form>
  );
}
