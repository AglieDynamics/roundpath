import { useId } from "react";
import {
  COMPONENT_LABEL,
  COMPONENT_MAX,
  SCORE_COMPONENTS,
  componentRange,
  isEvidenceComponent,
  signedPoints,
  type ScorePart,
} from "@/lib/match/score";
import s from "./match.module.css";

/** Ring filled to the score out of 100, in the brand gradient. */
export function ScoreRing({ score }: { score: number }) {
  const gradientId = useId();
  return (
    <svg className={s.ring} viewBox="0 0 40 40" role="img" aria-label={`Score ${score} of 100`}>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--brand-cyan)" />
          <stop offset="50%" stopColor="var(--brand-blue)" />
          <stop offset="100%" stopColor="var(--brand-purple)" />
        </linearGradient>
      </defs>
      <circle className={s.ringTrack} cx="20" cy="20" r="17" pathLength={100} />
      <circle
        className={s.ringValue}
        cx="20"
        cy="20"
        r="17"
        pathLength={100}
        stroke={`url(#${gradientId})`}
        strokeDasharray={`${score} 100`}
      />
      <text className={s.ringText} x="20" y="20" textAnchor="middle" dominantBaseline="central">
        {score}
      </text>
    </svg>
  );
}

function partLabel(part: ScorePart): string[] {
  const label = COMPONENT_LABEL[part.component];
  if (!isEvidenceComponent(part.component)) return [`${label} ${part.points} of ${COMPONENT_MAX[part.component]}`];
  // Evidence parts are signed and only described once they count.
  return part.missingData ? [] : [`${label} ${signedPoints(part.points)}`];
}

/**
 * One segment per fit component, each as wide as its points out of 100. Evidence parts are
 * signed adjustments, so they are named in the label and shown as pills rather than drawn.
 */
export function ScoreBar({ parts }: { parts: readonly ScorePart[] }) {
  return (
    <div className={s.bar} role="img" aria-label={parts.flatMap(partLabel).join(", ")}>
      {parts
        .filter((p) => !isEvidenceComponent(p.component))
        .map((p) => (
          <i key={p.component} data-component={p.component} style={{ width: `${p.points}%` }} />
        ))}
    </div>
  );
}

export function ScoreLegend() {
  return (
    <ul className={s.legend} aria-label="Score components and their points">
      {SCORE_COMPONENTS.map((c) => (
        <li key={c}>
          <i data-component={c} aria-hidden="true" />
          {COMPONENT_LABEL[c]} <span className="num">{componentRange(c)}</span>
        </li>
      ))}
    </ul>
  );
}
