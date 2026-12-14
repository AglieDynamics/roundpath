"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import {
  createEvaluationOrderAction,
  createPremiumOrderAction,
  createRereviewOrderAction,
  readFiguresAction,
} from "@/app/(app)/w/[slug]/raise/evaluations/new/actions";
import { Button } from "@/components/ui/Button";
import { Checkbox, SelectField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import { INPUT_STAGES, OVERLAY_IDS, OVERLAYS, QUALITATIVE_CHECKS } from "@/lib/evaluate/engine";
import {
  applyExtractedFigures,
  draftToInputs,
  initialDraft,
  isCurrency,
  type EvaluationPrefill,
  type FiguresDraft,
} from "@/lib/evaluate/figures-form";
import { COMPANY_MAX, PLAN_YEARS, SOURCE_MAX } from "@/lib/evaluate/inputs";
import { premiumPriceCents, promiseText } from "@/lib/evaluate/premium";
import { PRIVACY_NOTE, TIER_LABEL, type EvaluationTier } from "@/lib/evaluate/tiers";
import { integer, money } from "@/lib/format";
import { COMPANY_STAGE_LABEL, CURRENCIES } from "@/lib/taxonomy";
import s from "./evaluate.module.css";
import { MaterialPicker, type MaterialEntry } from "./MaterialPicker";

type ReadState = { status: "idle" } | { status: "reading" } | { status: "done"; message: string } | { status: "error"; message: string };

const STAGE_OPTIONS = INPUT_STAGES.map((v) => ({ value: v, label: COMPANY_STAGE_LABEL[v] }));
const CURRENCY_OPTIONS = CURRENCIES.map((c) => ({ value: c, label: c }));
const PLAN_COLUMNS = [
  { key: "revenue", label: "Revenue" },
  { key: "grossMargin", label: "Gross margin %" },
  { key: "opex", label: "Operating costs" },
] as const;
const QUALITATIVE_LABEL: Record<(typeof QUALITATIVE_CHECKS)[number], string> = {
  general: "General",
  market: "Market",
  management: "Management",
  sales: "Sales",
  purchasing: "Purchasing",
  product: "Product",
  financial: "Financial",
};

type Failure = { error: string; fieldErrors?: Record<string, string> };

/**
 * Orders an evaluation: the material (uploaded straight to storage), then the round figures
 * the engine runs on. "Read my files" can fill empty fields from the material, highlighted
 * with the file and page each came from, for the founder to check. Snapshot and Pro start
 * the draft at once; Premium goes to card payment first; a free re-review (`rereviewOf`, a
 * released Premium order) starts at once with no payment.
 */
export function NewEvaluationForm({
  slug,
  tier,
  prefill,
  rereviewOf,
}: {
  slug: string;
  tier: EvaluationTier;
  prefill: EvaluationPrefill;
  rereviewOf?: string;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [entries, setEntries] = useState<MaterialEntry[]>([]);
  const [draft, setDraft] = useState<FiguresDraft>(() => initialDraft(prefill));
  const [filled, setFilled] = useState<Set<string>>(new Set());
  const [sources, setSources] = useState<Record<string, string>>({});
  const [read, setRead] = useState<ReadState>({ status: "idle" });
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const [reading, startRead] = useTransition();
  const [redirecting, setRedirecting] = useState(false);

  // After a failed submit, take the person to the first field that needs attention.
  useEffect(() => {
    if (Object.keys(fieldErrors).length === 0) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [fieldErrors]);

  const uploading = entries.some((e) => e.phase === "uploading" || e.phase === "verifying");
  const ready = entries.filter((e): e is MaterialEntry & { fileId: string } => e.phase === "ready" && e.fileId !== null);
  const material = ready.map((e) => ({ fileId: e.fileId, role: e.role }));
  const busy = pending || reading || redirecting;
  /** A free re-review keeps the first report's company and stage. */
  const rereview = rereviewOf !== undefined;

  /** Changes one field; a highlighted field stops being highlighted once the founder edits it. */
  const edit = (path: string, change: (d: FiguresDraft) => FiguresDraft) => {
    setDraft((d) => change(d));
    if (filled.has(path)) {
      setFilled((f) => {
        const next = new Set(f);
        next.delete(path);
        return next;
      });
    }
  };

  const readFiles = () => {
    if (!material.some((m) => m.role === "deck")) {
      setRead({ status: "error", message: "Upload your deck first, then read it." });
      return;
    }
    setRead({ status: "reading" });
    startRead(async () => {
      const result = await readFiguresAction(slug, { files: material, company: draft.company, stage: draft.stage });
      if (!result.ok) {
        setRead({ status: "error", message: result.error });
        return;
      }
      const { figures, unread } = result.data;
      const notRead = unread.length > 0 ? ` Not read: ${unread.map((u) => `${u.fileName} (${u.reason})`).join(" ")}` : "";
      if (!figures) {
        setRead({ status: "done", message: `We couldn’t find figures to cite in these files. Enter them by hand.${notRead}` });
        return;
      }
      const applied = applyExtractedFigures(draft, figures);
      setDraft(applied.draft);
      setFilled(new Set(applied.filled));
      setSources(result.data.sources);
      setRead({
        status: "done",
        message:
          applied.filled.length > 0
            ? `Filled ${integer(applied.filled.length)} field${applied.filled.length === 1 ? "" : "s"} from your files. They’re highlighted with their source: check each one before you order.${notRead}`
            : `No empty field could be filled from your files.${notRead}`,
      });
    });
  };

  const submit = () => {
    setError(null);
    if (uploading) {
      setError("Wait for the uploads to finish.");
      return;
    }
    if (!material.some((m) => m.role === "deck")) {
      setFieldErrors({ files: "Add your deck as a PDF" });
      setError("Add your deck as a PDF.");
      return;
    }
    const { inputs, errors } = draftToInputs(draft);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setError("Check the highlighted fields.");
      return;
    }
    setFieldErrors({});
    const orderHref = (orderId: string) => `/w/${slug}/raise/evaluations/${orderId}`;
    const failed = (result: Failure) => {
      setError(result.error);
      setFieldErrors(result.fieldErrors ?? {});
    };
    start(async () => {
      if (tier === "premium" && rereviewOf) {
        const result = await createRereviewOrderAction(slug, { rereviewOf, inputs, files: material });
        if (!result.ok) return failed(result);
        router.push(orderHref(result.data.orderId));
      } else if (tier === "premium") {
        const result = await createPremiumOrderAction(slug, { inputs, files: material });
        if (!result.ok) return failed(result);
        setRedirecting(true);
        // Stripe Checkout is another site; without it the order page offers "Complete payment".
        if (result.data.checkoutUrl) window.location.assign(result.data.checkoutUrl);
        else router.push(`${orderHref(result.data.orderId)}?payment=unavailable`);
      } else {
        const result = await createEvaluationOrderAction(slug, { tier, inputs, files: material });
        if (!result.ok) return failed(result);
        router.push(orderHref(result.data.orderId));
      }
    });
  };

  const submitCopy =
    tier === "premium" && rereviewOf
      ? { note: `Your free re-review: no charge. Released within ${promiseText(draft.stage)}.`, button: "Request free re-review" }
      : tier === "premium"
        ? {
            note: `${money(premiumPriceCents(draft.stage) / 100)} for a ${COMPANY_STAGE_LABEL[draft.stage]} round, plus VAT where it applies. Released within ${promiseText(draft.stage)}, counted from payment.`,
            button: "Continue to payment",
          }
        : { note: "The AI draft usually takes under 30 minutes. We email you when it’s ready.", button: `Order ${TIER_LABEL[tier]} evaluation` };

  const hint = (path: string, fallback?: ReactNode) =>
    filled.has(path) && sources[path] ? <span className={s.source}>From {sources[path]}. Check it.</span> : fallback;
  const amountField = (path: string, label: string, value: string, set: (d: FiguresDraft, v: string) => FiguresDraft, fallbackHint?: string) => (
    <TextField
      label={label}
      name={path}
      value={value}
      inputMode="decimal"
      autoComplete="off"
      className={filled.has(path) ? s.filled : undefined}
      hint={hint(path, fallbackHint)}
      error={fieldErrors[path]}
      disabled={busy}
      onChange={(e) => {
        const v = e.currentTarget.value;
        edit(path, (d) => set(d, v));
      }}
    />
  );
  const planErrors = Object.entries(fieldErrors).filter(([k]) => k.startsWith("plan."));

  return (
    <form
      ref={formRef}
      className={s.form}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {error ? <Alert tone="error">{error}</Alert> : null}

      <fieldset className={s.fieldset}>
        <legend>Your material</legend>
        <p className={s.muted}>
          Upload the deck, the financial model and any documents. Claude reads every page and cites each figure to its file and
          page. {PRIVACY_NOTE}
        </p>
        <MaterialPicker slug={slug} entries={entries} setEntries={setEntries} disabled={busy} error={fieldErrors.files} />
        <div className={s.readRow}>
          <Button variant="secondary" onClick={readFiles} disabled={busy || uploading || ready.length === 0} aria-busy={reading}>
            {reading ? "Reading your files…" : "Read my files"}
          </Button>
          <span className={s.small} role="status">
            {read.status === "reading"
              ? "Claude is reading every page. This can take a few minutes."
              : read.status === "done"
                ? read.message
                : read.status === "idle"
                  ? "Optional: fill the empty figures below from your files."
                  : ""}
          </span>
        </div>
        {read.status === "error" ? <Alert tone="warn">{read.message}</Alert> : null}
      </fieldset>

      <fieldset className={s.fieldset}>
        <legend>Company and round</legend>
        <div className={s.grid2}>
          <TextField
            label="Company (required)"
            name="company"
            value={draft.company}
            maxLength={COMPANY_MAX}
            autoComplete="organization"
            required
            readOnly={rereview}
            hint={rereview ? "From your first report" : undefined}
            error={fieldErrors.company}
            disabled={busy}
            onChange={(e) => {
              const v = e.currentTarget.value;
              edit("company", (d) => ({ ...d, company: v }));
            }}
          />
          <SelectField
            label="Stage"
            name="stage"
            value={draft.stage}
            options={STAGE_OPTIONS}
            hint={rereview ? "From your first report" : undefined}
            error={fieldErrors.stage}
            disabled={busy || rereview}
            onChange={(e) => {
              const v = e.currentTarget.value;
              const stage = INPUT_STAGES.find((st) => st === v);
              if (stage) edit("stage", (d) => ({ ...d, stage }));
            }}
          />
          <SelectField
            label="Currency"
            name="currency"
            value={draft.currency}
            options={CURRENCY_OPTIONS}
            error={fieldErrors.currency}
            disabled={busy}
            onChange={(e) => {
              const v = e.currentTarget.value;
              if (isCurrency(v)) edit("currency", (d) => ({ ...d, currency: v }));
            }}
          />
          {amountField("roundSize", "Round size", draft.roundSize, (d, v) => ({ ...d, roundSize: v }), "e.g. 1.5m")}
          {amountField("preMoney", "Pre-money ask", draft.preMoney, (d, v) => ({ ...d, preMoney: v }), "Optional")}
          {amountField("cash", "Cash today", draft.cash, (d, v) => ({ ...d, cash: v }), "Cash in the bank before the round")}
        </div>
        <fieldset className={filled.has("overlays") ? `${s.fieldset} ${s.filled}` : s.fieldset}>
          <legend>Sector rules</legend>
          <p className={s.small}>{hint("overlays", "They shift the weights and set the gross margin norm the scores compare against.")}</p>
          <div className={s.checks}>
            {OVERLAY_IDS.map((o) => (
              <Checkbox
                key={o}
                label={OVERLAYS[o].label}
                checked={draft.overlays.includes(o)}
                disabled={busy}
                onChange={(e) => {
                  const on = e.currentTarget.checked;
                  edit("overlays", (d) => ({ ...d, overlays: on ? [...d.overlays, o] : d.overlays.filter((x) => x !== o) }));
                }}
              />
            ))}
          </div>
        </fieldset>
      </fieldset>

      <fieldset className={s.fieldset}>
        <legend>Five-year plan</legend>
        <p className={s.small}>Revenue and operating costs in thousands of {draft.currency}; gross margin in %. Leave blank what you don’t have.</p>
        <div className={s.plan} role="group" aria-label="Five-year plan">
          <span aria-hidden="true" />
          {PLAN_COLUMNS.map((c) => (
            <b key={c.key} aria-hidden="true">
              {c.label}
            </b>
          ))}
          {Array.from({ length: PLAN_YEARS }, (_, i) => (
            <PlanRow
              key={i}
              year={i}
              draft={draft}
              filled={filled}
              sources={sources}
              fieldErrors={fieldErrors}
              disabled={busy}
              onEdit={(path, key, value) =>
                edit(path, (d) => {
                  const row = [...d[key]];
                  row[i] = value;
                  return { ...d, [key]: row };
                })
              }
            />
          ))}
          {planErrors.length > 0 ? (
            <ul className={s.planErrors}>
              {planErrors.map(([path, message]) => (
                <li key={path}>
                  {planLabel(path)}: {message}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className={s.grid2}>
          {amountField("arrYear1", "ARR at the end of Year 1, in thousands", draft.arrYear1, (d, v) => ({ ...d, arrYear1: v }))}
        </div>
      </fieldset>

      <fieldset className={s.fieldset}>
        <legend>Unit economics</legend>
        <div className={s.grid2}>
          {amountField("unit.arpa", "Price per account, monthly", draft.arpa, (d, v) => ({ ...d, arpa: v }))}
          {amountField("unit.churn", "Monthly churn %", draft.churn, (d, v) => ({ ...d, churn: v }), "If you measure it")}
          {amountField("unit.cac", "Blended CAC", draft.cac, (d, v) => ({ ...d, cac: v }), "Fully loaded, per new account")}
        </div>
      </fieldset>

      <fieldset className={s.fieldset}>
        <legend>Valuation inputs</legend>
        <p className={s.small}>
          The valuation needs a peer EV/revenue multiple and where it comes from. Without both there is no valuation: the engine
          never guesses market multiples.
        </p>
        <div className={s.grid2}>
          {amountField("peerMultiple", "Peer EV/revenue multiple", draft.peerMultiple, (d, v) => ({ ...d, peerMultiple: v }), "e.g. 4.5")}
          <TextField
            label="Source and date of the multiple"
            name="peerMultipleSource"
            value={draft.peerMultipleSource}
            maxLength={SOURCE_MAX}
            autoComplete="off"
            className={filled.has("peerMultipleSource") ? s.filled : undefined}
            hint={hint("peerMultipleSource", "e.g. PitchBook SaaS comps, Q3 2026")}
            error={fieldErrors.peerMultipleSource}
            disabled={busy}
            onChange={(e) => {
              const v = e.currentTarget.value;
              edit("peerMultipleSource", (d) => ({ ...d, peerMultipleSource: v }));
            }}
          />
        </div>
        <fieldset className={s.fieldset}>
          <legend>Qualitative check</legend>
          <p className={s.small}>1 weak to 5 strong. The average sets the private-company discount, from 50% down to 30%.</p>
          <div className={s.qual}>
            {QUALITATIVE_CHECKS.map((k) => (
              <label key={k} className={s.qualRow}>
                <span>{QUALITATIVE_LABEL[k]}</span>
                <input
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  value={draft.qualitative[k]}
                  disabled={busy}
                  onChange={(e) => {
                    const v = Number(e.currentTarget.value);
                    edit(`qualitative.${k}`, (d) => ({ ...d, qualitative: { ...d.qualitative, [k]: v } }));
                  }}
                />
                <output className="num">{draft.qualitative[k]}</output>
              </label>
            ))}
          </div>
        </fieldset>
      </fieldset>

      <div className={s.submitRow}>
        <p className={`${s.small} num`}>{submitCopy.note}</p>
        <Button type="submit" disabled={busy || uploading} aria-busy={pending || redirecting}>
          {redirecting ? "Opening payment…" : pending ? "Ordering…" : submitCopy.button}
        </Button>
      </div>
    </form>
  );
}

const PLAN_LABEL: Record<string, string> = { revenue: "Revenue", grossMargin: "Gross margin", opex: "Operating costs" };

/** "plan.revenue.0" as "Revenue, Year 1". */
function planLabel(path: string): string {
  const [, key = "", year = "0"] = path.split(".");
  return `${PLAN_LABEL[key] ?? "Plan"}, Year ${Number(year) + 1}`;
}

function PlanRow({
  year,
  draft,
  filled,
  sources,
  fieldErrors,
  disabled,
  onEdit,
}: {
  year: number;
  draft: FiguresDraft;
  filled: Set<string>;
  sources: Record<string, string>;
  fieldErrors: Record<string, string>;
  disabled: boolean;
  onEdit: (path: string, key: (typeof PLAN_COLUMNS)[number]["key"], value: string) => void;
}) {
  return (
    <>
      <span className="num">Y{year + 1}</span>
      {PLAN_COLUMNS.map((c) => {
        const path = `plan.${c.key}.${year}`;
        const source = filled.has(path) ? sources[path] : undefined;
        return (
          <input
            key={c.key}
            name={path}
            className={filled.has(path) ? `${s.planInput} ${s.filled}` : s.planInput}
            value={draft[c.key][year] ?? ""}
            inputMode="decimal"
            autoComplete="off"
            aria-label={`${c.label}, Year ${year + 1}${source ? `, from ${source}` : ""}`}
            title={source ? `From ${source}` : undefined}
            aria-invalid={fieldErrors[path] ? true : undefined}
            disabled={disabled}
            onChange={(e) => onEdit(path, c.key, e.currentTarget.value)}
          />
        );
      })}
    </>
  );
}
