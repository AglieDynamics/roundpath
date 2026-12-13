import { integer, percent } from "@/lib/format";
import { FEATURE_LABEL, GATE_CAP, GATE_LABEL, SIGNAL_LABEL, type FitBreakdown } from "@/lib/intake/fit-score";
import s from "./triage.module.css";

/** Why the fit score is what it is: gates, features, evidence and mutual interest. */
export function FitBreakdownView({ breakdown }: { breakdown: FitBreakdown }) {
  const failedGates = breakdown.gates.filter((g) => !g.passed);
  return (
    <div className={s.breakdown}>
      <div className={s.bigScore}>
        <b>{breakdown.score}</b>
        <span>out of 100{breakdown.capped ? `, capped at ${GATE_CAP} by a gate` : ""}</span>
      </div>
      {!breakdown.thesisSet ? (
        <p className={s.muted}>You haven’t set a thesis yet, so every feature counts as a fit. Set one to rank applications by it.</p>
      ) : null}

      <section aria-labelledby="fit-features">
        <h3 id="fit-features">Fit features</h3>
        <ul className={s.features}>
          {breakdown.features.map((f) => (
            <li key={f.feature} className={s.feature}>
              <span>{FEATURE_LABEL[f.feature]}</span>
              <span className={s.meter} aria-hidden="true">
                {/* Width is the share of the feature's points earned: the one computed style here. */}
                <i style={{ width: `${Math.round((f.points / f.max) * 100)}%` }} />
              </span>
              <span className={`${s.points} num`}>
                {integer(f.points)}/{integer(f.max)}
              </span>
              <span className={s.reason}>{f.reason}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="fit-gates">
        <h3 id="fit-gates">Eligibility gates</h3>
        {failedGates.length === 0 ? (
          <p className={s.muted}>Both gates passed: {breakdown.gates.map((g) => g.reason.toLowerCase()).join("; ")}.</p>
        ) : (
          <ul className={s.notes}>
            {failedGates.map((g) => (
              <li key={g.gate}>
                {GATE_LABEL[g.gate]}: {g.reason}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="fit-evidence">
        <h3 id="fit-evidence">Evidence ({percent(breakdown.confidence.value, { ratio: true, digits: 0 })} verified)</h3>
        <ul className={s.notes}>
          {breakdown.confidence.signals.map((signal) => (
            <li key={signal.signal}>
              {SIGNAL_LABEL[signal.signal]}: {signal.earned >= signal.weight ? "yes" : signal.earned > 0 ? "partly" : "no"}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="fit-mutual">
        <h3 id="fit-mutual">Mutual fit</h3>
        <ul className={s.notes}>
          {breakdown.mutual.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}
