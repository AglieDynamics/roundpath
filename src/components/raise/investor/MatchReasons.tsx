import s from "./investor.module.css";

/** The Match score and reasons captured when the investor was added from Match or the shortlist. */
export function MatchReasons({
  score,
  reasons,
  fromDirectory,
}: {
  score: number | null;
  reasons: { label: string; points: number }[];
  fromDirectory: boolean;
}) {
  if (score === null && reasons.length === 0) {
    return (
      <p className={s.muted}>
        {fromDirectory
          ? "Added without a Match score. Investors you add from Match keep their score and reasons."
          : "Added by name, so there is no Match score."}
      </p>
    );
  }
  const sorted = [...reasons].sort((a, b) => b.points - a.points);
  return (
    <div>
      {score !== null ? (
        <p className={s.score}>
          <b className="num">{score}</b>
          <span>Match score out of 100</span>
        </p>
      ) : null}
      {sorted.length > 0 ? (
        <ul className={s.reasons}>
          {sorted.map((r) => (
            <li key={r.label}>
              <span>{r.label}</span>
              <b className="num">{r.points > 0 ? `+${r.points}` : r.points}</b>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
