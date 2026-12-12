import { date, money, percent, relativeDays, toDate } from "@/lib/format";
import { RoundDialog, type RoundFields } from "./RoundDialog";
import s from "./pipeline.module.css";

/** Round name, committed against target with a progress bar, and the target close date. */
export function RoundHeader({
  slug,
  round,
  committed,
  progress,
  today,
  canEdit,
}: {
  slug: string;
  round: RoundFields;
  committed: number;
  /** committed / target, or null without a target. */
  progress: number | null;
  today: string;
  canEdit: boolean;
}) {
  const now = toDate(today) ?? undefined;
  const filled = progress === null ? 0 : Math.min(progress, 1);
  const share = progress === null ? null : percent(progress, { ratio: true, digits: 0 });

  return (
    <section className={s.round} aria-labelledby="round-title">
      <div className={s.roundTop}>
        <div>
          <h2 id="round-title">{round.name}</h2>
          <p>
            {round.targetClose ? (
              <>
                Target close {date(round.targetClose)} ({relativeDays(round.targetClose, now)})
              </>
            ) : (
              "No target close date yet"
            )}
          </p>
        </div>
        {canEdit ? <RoundDialog slug={slug} round={round} /> : null}
      </div>
      <div className={s.figures}>
        <b className="num">{money(committed, round.currency)}</b>
        <span>
          committed
          {round.targetAmount !== null ? (
            <>
              {" "}
              of <span className="num">{money(round.targetAmount, round.currency)}</span> target
            </>
          ) : null}
        </span>
      </div>
      {progress !== null ? (
        <div
          className={s.bar}
          role="progressbar"
          aria-label="Round progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(filled * 100)}
          aria-valuetext={`${share} of target committed`}
        >
          <div className={s.barFill} style={{ width: `${filled * 100}%` }} />
        </div>
      ) : null}
      <div className={s.roundFoot}>
        <span className="num">{share ? `${share} of target committed` : "Set a target to track progress"}</span>
        <span>Counts amounts on investors in the Committed column.</span>
      </div>
    </section>
  );
}
