import { Pill, type Tone } from "@/components/ui/Layout";
import type { FounderGate } from "@/lib/evaluate/premium";
import { dateTime } from "@/lib/format";
import { LATE_REFUND_SHARE, type SlaStatus } from "@/lib/review/rules";
import s from "./evaluate.module.css";

const SLA: Record<SlaStatus, { label: string; tone: Tone }> = {
  on_track: { label: "On track", tone: "ok" },
  due_soon: { label: "Due within a day", tone: "warn" },
  late: { label: "Late", tone: "danger" },
  paused: { label: "Paused", tone: "warn" },
};

function gateState(g: FounderGate): string {
  switch (g.status) {
    case "signed":
      return "Signed";
    case "waiting":
      return "Not started";
    case "open":
    case "sent_back": {
      const verb = g.status === "sent_back" ? "Being redone" : "In progress";
      if (!g.assigned) return "Waiting for a reviewer";
      return g.dueAt ? `${verb} · due ${dateTime(g.dueAt)}` : verb;
    }
  }
}

/**
 * The delivery promise and the six gates while the review runs. Gates show the role that
 * holds them, never a name: names appear on the released report with each signature.
 */
export function ReviewProgress({
  gates,
  promise,
  sla,
  promiseRule,
}: {
  gates: FounderGate[];
  /** The promise with every pause added; null until the order is paid. */
  promise: Date | null;
  sla: SlaStatus | null;
  /** e.g. "5 business days from complete material". */
  promiseRule: string;
}) {
  return (
    <section className={s.section} aria-labelledby="review-title">
      <div className={s.sectionHead}>
        <h2 id="review-title">Review</h2>
        {sla ? <Pill tone={SLA[sla].tone}>{SLA[sla].label}</Pill> : null}
      </div>
      {promise ? (
        <p className={s.muted}>
          Due by <b className="num">{dateTime(promise)}</b>, {promiseRule}.{" "}
          {sla === "paused"
            ? "Paused while we wait for your answer: the date moves out by however long that takes."
            : sla === "late"
              ? `Running late. When we release after this date, ${Math.round(LATE_REFUND_SHARE * 100)}% of the price comes back to your card automatically.`
              : null}
        </p>
      ) : null}
      <ol className={s.gateList} aria-label="Review gates">
        {gates.map((g) => (
          <li key={g.gate} className={s.gateItem} data-status={g.status} aria-current={g.status === "open" || g.status === "sent_back" ? "step" : undefined}>
            <span className={s.gateId}>{g.gate}</span>
            <span className={s.gateText}>
              <b>{g.name}</b>
              <span className={s.small}>{g.roleLabel}</span>
            </span>
            <span className={`${s.gateState} num`}>{gateState(g)}</span>
          </li>
        ))}
      </ol>
      <p className={s.small}>
        Each gate is checked and signed by a different named reviewer. While the review runs you see the role holding each gate;
        the reviewers’ names and signatures are on the released report.
      </p>
    </section>
  );
}
