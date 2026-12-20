import { Pill } from "@/components/ui/Layout";
import { SCORING_STATUS_LABEL } from "@/lib/intake/triage-rules";
import s from "./triage.module.css";

type ScoringStatus = keyof typeof SCORING_STATUS_LABEL;

/**
 * Fit score out of 100 with a meter; while there is none, the scoring status instead. A score
 * computed without a thesis ranks nothing, so it reads "No thesis set" rather than a number.
 */
export function Score({ score, status, thesisSet }: { score: number | null; status: ScoringStatus; thesisSet: boolean | null }) {
  if (score === null || thesisSet === false) {
    return (
      <div className={s.score}>
        <span className={s.scoreNone}>{score !== null ? "No thesis set" : status === "failed" ? "No score" : "Scoring…"}</span>
      </div>
    );
  }
  return (
    <div className={s.score} aria-label={`Fit score ${score} out of 100`}>
      <span className={s.scoreValue} aria-hidden="true">
        {score}
        <small>/100</small>
      </span>
      <span className={s.meter} aria-hidden="true">
        {/* Width is the score itself: the one computed style here. */}
        <i style={{ width: `${score}%` }} />
      </span>
    </div>
  );
}

const STATUS_TONE: Record<ScoringStatus, "neutral" | "ok" | "danger" | "accent"> = {
  pending: "neutral",
  scoring: "accent",
  scored: "ok",
  failed: "danger",
};

export function ScoringPill({ status }: { status: ScoringStatus }) {
  return <Pill tone={STATUS_TONE[status]}>{SCORING_STATUS_LABEL[status]}</Pill>;
}
