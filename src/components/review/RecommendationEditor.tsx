"use client";

import { useCallback, useRef, useState } from "react";
import { saveRecommendationAction } from "@/app/review/orders/[id]/actions";
import { TextAreaField } from "@/components/ui/Field";
import { RECOMMENDATION_LABEL, RECOMMENDATIONS, type Recommendation } from "@/lib/evaluate/engine";
import { RECOMMENDATION_MIN_LENGTH } from "@/lib/review/rules";
import { SaveState } from "./SaveState";
import { useAutosave } from "./use-autosave";
import r from "./review.module.css";

type Draft = { recommendation: string; verdict: Recommendation | null };

/**
 * G5: the verdict and the recommendation in the partner's own words, saved as they go.
 * The AI draft's call is shown for reference only.
 */
export function RecommendationEditor({
  orderId,
  initial,
  aiCall,
}: {
  orderId: string;
  initial: Draft;
  aiCall: string | null;
}) {
  const [draft, setDraft] = useState<Draft>(initial);
  const latest = useRef(initial);
  const save = useCallback((value: Draft) => saveRecommendationAction(orderId, value), [orderId]);
  const { status, schedule, flush } = useAutosave(save);
  const update = (next: Draft, now: boolean) => {
    latest.current = next;
    setDraft(next);
    schedule(next);
    if (now) flush();
  };
  const length = draft.recommendation.trim().length;

  return (
    <div className={r.block}>
      <h3>Recommendation</h3>
      {aiCall ? <p className={r.small}>The AI draft says {aiCall}. Your verdict replaces it on the released report.</p> : null}
      <fieldset className={r.verdicts}>
        <legend>Verdict</legend>
        {RECOMMENDATIONS.map((v) => (
          <label key={v} className={r.verdict}>
            <input
              type="radio"
              name="verdict"
              value={v}
              checked={draft.verdict === v}
              onChange={() => update({ ...latest.current, verdict: v }, true)}
            />
            {RECOMMENDATION_LABEL[v]}
          </label>
        ))}
      </fieldset>
      <TextAreaField
        label="Recommendation in your own words"
        name="recommendation"
        value={draft.recommendation}
        rows={6}
        maxLength={4_000}
        hint="Signed with your name and shown on the released report."
        onChange={(e) => update({ ...latest.current, recommendation: e.currentTarget.value }, false)}
        onBlur={flush}
      />
      <div className={r.fieldFoot}>
        <SaveState status={status} />
        <span className={`num ${length < RECOMMENDATION_MIN_LENGTH ? r.short : ""}`}>
          {length < RECOMMENDATION_MIN_LENGTH ? `${RECOMMENDATION_MIN_LENGTH - length} more characters to sign` : `${length} characters`}
        </span>
      </div>
    </div>
  );
}
