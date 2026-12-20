"use client";

import { useId, useState, useTransition, type FormEvent } from "react";
import { saveMatchProfileAction } from "@/app/(site)/match/actions";
import { FilterRail } from "@/components/site/FilterRail";
import f from "@/components/site/filters.module.css";
import { useUrlDraft } from "@/components/site/useUrlDraft";
import { Button } from "@/components/ui/Button";
import { integer, money } from "@/lib/format";
import {
  DEFAULT_MATCH_INPUT,
  MAX_MATCH_SECTORS,
  keywordsText,
  matchSearchParams,
  parseKeywords,
  parseRoundSize,
} from "@/lib/match/params";
import {
  INVESTOR_TYPE_FILTERS,
  INVESTOR_TYPE_FILTER_LABEL,
  MATCH_STAGES,
  type Geography,
  type MatchInput,
} from "@/lib/match/score";
import { COMPANY_STAGE_LABEL, SECTORS, type Sector } from "@/lib/taxonomy";
import s from "./match.module.css";

const ROUND_PRESETS = [500_000, 1_500_000, 5_000_000, 15_000_000] as const;
/** Typing settles for this long before the results update. */
const TYPING_DELAY_MS = 350;

/** Match input as the form holds it: free text kept as typed, geography as a select value. */
type Draft = Omit<MatchInput, "geography" | "roundSizeUsd" | "keywords"> & {
  /** "", "region:Europe" or "country:France". */
  geography: string;
  roundText: string;
  keywordsText: string;
};

function toDraft(input: MatchInput): Draft {
  return {
    stage: input.stage,
    sectors: input.sectors,
    geography: input.geography ? `${input.geography.kind}:${input.geography.value}` : "",
    roundText: input.roundSizeUsd ? integer(input.roundSizeUsd) : "",
    keywordsText: keywordsText(input.keywords),
    investorType: input.investorType,
    onlyWithData: input.onlyWithData,
  };
}

function toGeography(value: string): Geography | null {
  const [kind, ...rest] = value.split(":");
  const place = rest.join(":");
  if (!place || (kind !== "region" && kind !== "country")) return null;
  return { kind, value: place };
}

function toInput(draft: Draft): MatchInput {
  return {
    stage: draft.stage,
    sectors: draft.sectors,
    geography: toGeography(draft.geography),
    roundSizeUsd: parseRoundSize(draft.roundText),
    keywords: parseKeywords(draft.keywordsText),
    investorType: draft.investorType,
    onlyWithData: draft.onlyWithData,
  };
}

function summary(input: MatchInput): string {
  return [
    COMPANY_STAGE_LABEL[input.stage],
    input.sectors.join(", "),
    input.geography?.value,
    input.roundSizeUsd ? money(input.roundSizeUsd, "USD") : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * The round being matched. Every change updates the URL, so results are shareable and
 * rendered on the server. Signed-in people's input is also kept as their Match profile.
 */
export function MatchForm({
  initial,
  regions,
  countries,
  signedIn,
}: {
  initial: MatchInput;
  regions: string[];
  countries: string[];
  signedIn: boolean;
}) {
  const [profileError, setProfileError] = useState<string | null>(null);
  const [, startSaving] = useTransition();
  const { draft, apply } = useUrlDraft<Draft>({
    path: "/match",
    query: matchSearchParams(initial).toString(),
    draftFromProps: () => toDraft(initial),
    toQuery: (d) => matchSearchParams(toInput(d)).toString(),
    onCommit: (d) => {
      if (!signedIn) return;
      startSaving(async () => {
        const result = await saveMatchProfileAction(toInput(d));
        setProfileError(result.ok ? null : result.error);
      });
    },
  });
  const [sectorLimitHit, setSectorLimitHit] = useState(false);
  const id = useId();

  const toggleSector = (sector: Sector, on: boolean) => {
    if (on && draft.sectors.length >= MAX_MATCH_SECTORS) {
      setSectorLimitHit(true);
      return;
    }
    setSectorLimitHit(false);
    apply({ ...draft, sectors: on ? [...draft.sectors, sector] : draft.sectors.filter((x) => x !== sector) });
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    apply(draft);
  };

  const roundSize = parseRoundSize(draft.roundText);

  return (
    <FilterRail title="Your round" summary={summary(toInput(draft))}>
      <form className={f.body} onSubmit={onSubmit} autoComplete="off" aria-label="Your round">
        <fieldset className={f.fieldset}>
          <legend>Stage</legend>
          <div className={f.segmented}>
            {MATCH_STAGES.map((stage) => (
              <label key={stage}>
                <input
                  type="radio"
                  name="stage"
                  value={stage}
                  checked={draft.stage === stage}
                  onChange={() => apply({ ...draft, stage })}
                />
                <span>{COMPANY_STAGE_LABEL[stage]}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className={f.fieldset} aria-describedby={`${id}-sectors-hint`}>
          <legend>Sectors</legend>
          <p id={`${id}-sectors-hint`} className={sectorLimitHit ? f.hintWarn : f.hint} role="status">
            {sectorLimitHit
              ? "You can pick up to three. Remove one to add another."
              : `Up to three · ${draft.sectors.length} chosen`}
          </p>
          <div className={f.chips}>
            {SECTORS.map((sector) => (
              <label key={sector} className={f.chip}>
                <input
                  type="checkbox"
                  checked={draft.sectors.includes(sector)}
                  onChange={(e) => toggleSector(sector, e.target.checked)}
                />
                <span>{sector}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <label className={f.field}>
          Where you raise
          <select className={f.control} value={draft.geography} onChange={(e) => apply({ ...draft, geography: e.target.value })}>
            <option value="">Anywhere</option>
            <optgroup label="Regions">
              {regions.map((r) => (
                <option key={r} value={`region:${r}`}>
                  {r}
                </option>
              ))}
            </optgroup>
            <optgroup label="Countries">
              {countries.map((c) => (
                <option key={c} value={`country:${c}`}>
                  {c}
                </option>
              ))}
            </optgroup>
          </select>
        </label>

        <div className={f.field}>
          <label htmlFor={`${id}-round`}>Round size (USD)</label>
          <input
            id={`${id}-round`}
            className={f.control}
            inputMode="decimal"
            placeholder="1,500,000"
            value={draft.roundText}
            aria-describedby={`${id}-round-hint`}
            onChange={(e) => apply({ ...draft, roundText: e.target.value }, TYPING_DELAY_MS)}
          />
          <span id={`${id}-round-hint`} className={f.hint}>
            {draft.roundText && !roundSize
              ? "Enter an amount such as 1,500,000."
              : roundSize
                ? `Matching cheques for a ${money(roundSize, "USD")} round.`
                : "Leave empty to skip cheque size."}
          </span>
          <div className={s.presets} role="group" aria-label="Common round sizes">
            {ROUND_PRESETS.map((amount) => (
              <button
                key={amount}
                type="button"
                aria-pressed={roundSize === amount}
                onClick={() => apply({ ...draft, roundText: integer(amount) })}
              >
                {money(amount, "USD")}
              </button>
            ))}
          </div>
        </div>

        <div className={f.field}>
          <label htmlFor={`${id}-keywords`}>Keywords</label>
          <input
            id={`${id}-keywords`}
            className={f.control}
            placeholder="developer tools, data infrastructure"
            value={draft.keywordsText}
            aria-describedby={`${id}-keywords-hint`}
            onChange={(e) => apply({ ...draft, keywordsText: e.target.value }, TYPING_DELAY_MS)}
          />
          <span id={`${id}-keywords-hint`} className={f.hint}>
            Separate with commas. Matched against each firm’s name, description and stated focus.
          </span>
        </div>

        <label className={f.field}>
          Investor types
          <select
            className={f.control}
            value={draft.investorType}
            onChange={(e) => {
              const investorType = INVESTOR_TYPE_FILTERS.find((t) => t === e.target.value);
              if (investorType) apply({ ...draft, investorType });
            }}
          >
            {INVESTOR_TYPE_FILTERS.map((t) => (
              <option key={t} value={t}>
                {INVESTOR_TYPE_FILTER_LABEL[t]}
              </option>
            ))}
          </select>
        </label>

        <label className={f.toggle}>
          <input
            type="checkbox"
            checked={draft.onlyWithData}
            onChange={(e) => apply({ ...draft, onlyWithData: e.target.checked })}
          />
          Only firms with stage or sector data
        </label>

        <div className={f.formActions}>
          <Button
            variant="secondary"
            size="small"
            onClick={() => {
              setSectorLimitHit(false);
              apply(toDraft(DEFAULT_MATCH_INPUT));
            }}
          >
            Reset
          </Button>
          {profileError ? (
            <span className={f.hintWarn} role="alert">
              Your Match profile wasn’t saved. {profileError}
            </span>
          ) : null}
        </div>
      </form>
    </FilterRail>
  );
}
