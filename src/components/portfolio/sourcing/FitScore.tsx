import { integer } from "@/lib/format";
import { FIT_COMPONENT_LABEL, STRONG_FIT_SCORE, type Fit } from "@/lib/portfolio/sourcing-score";
import s from "./sourcing.module.css";

/** The fit score out of 100, green from 70. */
export function FitBadge({ score }: { score: number }) {
  return (
    <div className={[s.score, score >= STRONG_FIT_SCORE ? s.strong : ""].filter(Boolean).join(" ")}>
      <b className="num">{integer(score)}</b>
      <span>fit of 100</span>
    </div>
  );
}

/** One bar segment per part, each as wide as its points out of 100, with the reason under each. */
export function FitBreakdown({ fit }: { fit: Fit }) {
  const label = fit.parts.map((p) => `${FIT_COMPONENT_LABEL[p.component]} ${p.points} of ${p.max}`).join(", ");
  return (
    <div className={s.breakdown}>
      <div className={s.bar} role="img" aria-label={label}>
        {fit.parts.map((p) => (
          <i key={p.component} data-component={p.component} style={{ width: `${p.points}%` }} />
        ))}
      </div>
      <dl className={s.parts}>
        {fit.parts.map((p) => (
          <div key={p.component}>
            <dt>
              <i data-component={p.component} aria-hidden="true" />
              {FIT_COMPONENT_LABEL[p.component]}{" "}
              <span className="num">
                {p.points}/{p.max}
              </span>
            </dt>
            <dd>{p.reason}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
