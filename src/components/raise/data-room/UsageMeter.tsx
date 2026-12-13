import { Card } from "@/components/ui/Layout";
import { fileSize, percent } from "@/lib/format";
import { quotaUsage } from "@/lib/raise/data-room-rules";
import s from "./data-room.module.css";

/** fileSize rounds up to 1 KB so tiny files show; an empty room should read as empty. */
function stored(bytes: number): string {
  return bytes === 0 ? "0 KB" : fileSize(bytes);
}

/** Storage used against the plan's data room allowance, with a warning when nearly full. */
export function UsageMeter({ usedBytes, limitBytes }: { usedBytes: number; limitBytes: number }) {
  const usage = quotaUsage(usedBytes, limitBytes);
  return (
    <Card className={s.usage}>
      <div className={s.usageHead}>
        <span>
          <b className="num">{stored(usage.usedBytes)}</b> of <span className="num">{fileSize(usage.limitBytes)}</span> used
        </span>
        <span className={`${s.muted} num`}>{stored(usage.remainingBytes)} free</span>
      </div>
      <div
        className={s.meter}
        data-full={usage.nearlyFull}
        role="meter"
        aria-label="Data room storage used"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(usage.ratio * 100)}
        aria-valuetext={`${percent(usage.ratio, { ratio: true, digits: 0 })} of ${fileSize(usage.limitBytes)} used`}
      >
        <i style={{ width: `${usage.ratio * 100}%` }} />
      </div>
      {usage.nearlyFull ? (
        <p className={s.small}>Your data room is nearly full. Remove files you no longer share to make room for new ones.</p>
      ) : null}
    </Card>
  );
}
