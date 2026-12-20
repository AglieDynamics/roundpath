"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { submitApplicationAction, type ApplyResult } from "@/app/apply/[slug]/actions";
import { Button } from "@/components/ui/Button";
import { Checkbox, SelectField, TextAreaField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { FieldErrors } from "@/lib/action-result";
import { integer } from "@/lib/format";
import { ANSWER_MAX, COMPANY_NAME_MAX, MAX_SECTORS, ONE_LINER_MAX, PERSON_NAME_MAX, answerKey, consentFields, type FormQuestion } from "@/lib/intake/fields";
import { COMPANY_STAGE_LABEL, COMPANY_STAGES, CURRENCIES, SECTORS } from "@/lib/taxonomy";
import { DeckPicker, type DeckValue } from "./DeckPicker";
import s from "./apply.module.css";

type Failure = { error: string; fieldErrors: FieldErrors };

const STAGE_OPTIONS = [{ value: "", label: "Choose a stage" }, ...COMPANY_STAGES.map((v) => ({ value: v, label: COMPANY_STAGE_LABEL[v] }))];
const CURRENCY_OPTIONS = CURRENCIES.map((c) => ({ value: c, label: c }));

/** Fields in the order they appear, so focus can go to the first one with a problem. */
function focusOrder(questions: readonly FormQuestion[]): string[] {
  return [
    "companyName",
    "website",
    "oneLiner",
    "stage",
    "sectors",
    "country",
    "roundSize",
    "currency",
    "founderName",
    "founderEmail",
    ...questions.map((q) => answerKey(q.id)),
    "deck",
    "consent",
  ];
}

function focusTarget(field: string): HTMLElement | null {
  if (field === "sectors") return document.getElementById("sector-0");
  return document.getElementById(field);
}

export function ApplyForm({
  slug,
  investorName,
  questions,
  countries,
  sharesScorecard,
}: {
  slug: string;
  investorName: string;
  questions: FormQuestion[];
  countries: string[];
  /** The investor sends founders their deck scorecard once it's ready. */
  sharesScorecard: boolean;
}) {
  const [sectors, setSectors] = useState<string[]>([]);
  const [oneLinerLength, setOneLinerLength] = useState(0);
  const [deck, setDeck] = useState<DeckValue>({ status: "empty" });
  const [consent, setConsent] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [focusRequest, setFocusRequest] = useState(0);
  const [done, setDone] = useState<ApplyResult | null>(null);
  const [pending, start] = useTransition();
  const errors = failure?.fieldErrors ?? {};
  const shared = consentFields(questions);

  // After a failed submit, move focus to the first field with a problem.
  useEffect(() => {
    if (focusRequest === 0 || !failure) return;
    const first = focusOrder(questions).find((field) => failure.fieldErrors[field]);
    (first ? focusTarget(first) : null)?.focus();
  }, [focusRequest, failure, questions]);

  const reject = (next: Failure) => {
    setFailure(next);
    setFocusRequest((n) => n + 1);
  };

  if (done) return <Confirmation investorName={investorName} result={done} />;

  const sectorsFull = sectors.length >= MAX_SECTORS;

  return (
    <form
      className={s.form}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (deck.status === "busy") {
          reject({ error: "Your deck is still uploading.", fieldErrors: { deck: "Wait for your deck to finish uploading" } });
          return;
        }
        const data = new FormData(e.currentTarget);
        const text = (name: string) => String(data.get(name) ?? "");
        const input = {
          companyName: text("companyName"),
          website: text("website"),
          founderName: text("founderName"),
          founderEmail: text("founderEmail"),
          stage: text("stage"),
          sectors,
          country: text("country"),
          roundSize: text("roundSize"),
          currency: text("currency"),
          oneLiner: text("oneLiner"),
          answers: Object.fromEntries(questions.map((q) => [q.id, text(answerKey(q.id))])),
          deck: deck.status === "ready" ? { fileId: deck.fileId, token: deck.token } : null,
          consentedFields: shared.map((f) => f.key),
          consent,
        };
        start(async () => {
          const result = await submitApplicationAction(slug, input);
          if (!result.ok) {
            reject({ error: result.error, fieldErrors: result.fieldErrors ?? {} });
            return;
          }
          setFailure(null);
          setDone(result.data);
        });
      }}
    >
      <p className={s.lead}>Every field is required unless it says optional. It takes about five minutes.</p>
      {failure ? <Alert tone="error">{failure.error}</Alert> : null}

      <fieldset className={s.section}>
        <legend>Your company</legend>
        <div className={s.row}>
          <TextField label="Company name" name="companyName" autoComplete="organization" maxLength={COMPANY_NAME_MAX} error={errors.companyName} />
          <TextField
            label="Company website"
            name="website"
            type="url"
            inputMode="url"
            autoComplete="url"
            spellCheck={false}
            placeholder="acme.com"
            error={errors.website}
          />
        </div>
        <TextField
          label="One-line description"
          name="oneLiner"
          maxLength={ONE_LINER_MAX}
          placeholder="Robots that sort parcels for regional couriers"
          error={errors.oneLiner}
          hint={<span className="num">{`${integer(oneLinerLength)} of ${integer(ONE_LINER_MAX)} characters`}</span>}
          onChange={(e) => setOneLinerLength(e.currentTarget.value.length)}
        />
      </fieldset>

      <fieldset className={s.section}>
        <legend>Stage and round</legend>
        <div className={s.row}>
          <SelectField label="Stage" name="stage" options={STAGE_OPTIONS} defaultValue="" error={errors.stage} />
          <TextField
            label="Country"
            name="country"
            list="apply-countries"
            autoComplete="country-name"
            placeholder="Germany"
            hint="Where the company is based"
            error={errors.country}
          />
          <datalist id="apply-countries">
            {countries.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </div>
        <fieldset
          className={s.group}
          aria-describedby={["sectors-hint", errors.sectors ? "sectors-error" : ""].filter(Boolean).join(" ")}
        >
          <legend>Sectors</legend>
          <span id="sectors-hint" className={s.groupHint}>
            Choose up to {MAX_SECTORS}.
          </span>
          <div className={s.choices}>
            {SECTORS.map((sector, i) => {
              const checked = sectors.includes(sector);
              return (
                <Checkbox
                  key={sector}
                  id={`sector-${i}`}
                  label={sector}
                  checked={checked}
                  disabled={!checked && sectorsFull}
                  aria-invalid={errors.sectors ? true : undefined}
                  onChange={(e) => {
                    const on = e.currentTarget.checked;
                    setSectors((current) => (on ? [...current, sector] : current.filter((v) => v !== sector)));
                  }}
                />
              );
            })}
          </div>
          {errors.sectors ? (
            <span id="sectors-error" className={s.groupError}>
              {errors.sectors}
            </span>
          ) : null}
        </fieldset>
        <div className={`${s.row} ${s.rowWide}`}>
          <TextField
            label="Round size"
            name="roundSize"
            inputMode="decimal"
            autoComplete="off"
            placeholder="1.5m"
            hint="The whole round, e.g. 750k or 1.5m"
            error={errors.roundSize}
          />
          <SelectField label="Currency" name="currency" options={CURRENCY_OPTIONS} defaultValue="EUR" error={errors.currency} />
        </div>
      </fieldset>

      <fieldset className={s.section}>
        <legend>About you</legend>
        <div className={s.row}>
          <TextField label="Your name" name="founderName" autoComplete="name" maxLength={PERSON_NAME_MAX} error={errors.founderName} />
          <TextField
            label="Your work email"
            name="founderEmail"
            type="email"
            autoComplete="email"
            spellCheck={false}
            placeholder="ana@acme.com"
            hint="On the company’s domain"
            error={errors.founderEmail}
          />
        </div>
      </fieldset>

      {questions.length > 0 ? (
        <fieldset className={s.section}>
          <legend>{investorName} asks</legend>
          {questions.map((q) => (
            <TextAreaField
              key={q.id}
              label={q.required ? q.label : `${q.label} (optional)`}
              name={answerKey(q.id)}
              maxLength={ANSWER_MAX}
              rows={4}
              error={errors[answerKey(q.id)]}
            />
          ))}
        </fieldset>
      ) : null}

      <fieldset className={s.section}>
        <legend>Your deck</legend>
        <DeckPicker slug={slug} error={errors.deck} onChange={setDeck} />
      </fieldset>

      <section className={s.consent} aria-labelledby="consent-title" data-invalid={errors.consent ? "true" : undefined}>
        <h2 id="consent-title">What {investorName} receives</h2>
        <ul>
          {shared.map((f) => (
            <li key={f.key}>{f.label}</li>
          ))}
        </ul>
        {sharesScorecard ? (
          <p>
            {investorName} also gets a fit score against their thesis and a scorecard of your deck. You receive the scorecard too: we
            email you a private link to it once it’s ready. Your deck and the scorecard stay private to you and {investorName}: they
            are never added to the RoundPath directory or used to train models.
          </p>
        ) : (
          <p>
            {investorName} also gets a fit score against their thesis and a scorecard of your deck. Your deck and the scorecard stay
            private to {investorName}: they are never added to the RoundPath directory or used to train models.
          </p>
        )}
        <Checkbox
          id="consent"
          name="consent"
          label={`I agree to share these details with ${investorName}`}
          checked={consent}
          aria-invalid={errors.consent ? true : undefined}
          aria-describedby={errors.consent ? "consent-error" : undefined}
          onChange={(e) => setConsent(e.currentTarget.checked)}
        />
        {errors.consent ? (
          <span id="consent-error" className={s.groupError}>
            {errors.consent}
          </span>
        ) : null}
      </section>

      <div className={s.actions}>
        <Button type="submit" className={s.submit} disabled={pending} aria-busy={pending}>
          {pending ? "Sending…" : `Send to ${investorName}`}
        </Button>
      </div>
    </form>
  );
}

function Confirmation({ investorName, result }: { investorName: string; result: ApplyResult }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section className={s.done} role="status" aria-labelledby="done-title">
      <span className={s.check} aria-hidden="true">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="m5 12.5 4.5 4.5L19 7.5" />
        </svg>
      </span>
      <h2 id="done-title" ref={heading} tabIndex={-1}>
        Application sent to {investorName}
      </h2>
      <p>
        We emailed a confirmation to <b>{result.email}</b>. {investorName} reviews every application and replies by email.
      </p>
      {result.notes.length > 0 ? (
        <ul>
          {result.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
