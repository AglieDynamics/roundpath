import { money } from "@/lib/format";
import { PREMIUM_REVIEW_PRICES } from "@/lib/plans";
import { GATES } from "@/lib/taxonomy";
import { LATE_REFUND_SHARE, promiseBusinessDays, REREVIEW_WINDOW_DAYS } from "@/lib/review/rules";
import s from "./evaluate.module.css";

const GATE_NAMES = GATES.map((g) => g.name.toLowerCase()).join(", ");

/** What a Premium order costs and promises, before the founder commits to it. */
export function PremiumTerms() {
  return (
    <section className={s.section} aria-labelledby="premium-terms">
      <h2 id="premium-terms">How Premium works</h2>
      <div className={s.terms}>
        <dl className={s.prices}>
          {PREMIUM_REVIEW_PRICES.map((p) => (
            <div key={p.stage}>
              <dt>{p.stage}</dt>
              <dd className="num">{money(p.price)}</dd>
            </div>
          ))}
          <p className={s.small}>Per order, on any plan, plus VAT where it applies. Paid by card.</p>
        </dl>
        <ul className={s.rules}>
          <li>
            <b>Signed by named people.</b> The AI draft goes through six gates ({GATE_NAMES}), each checked and signed by a
            different RoundPath reviewer.
          </li>
          <li>
            <b>On time, or {Math.round(LATE_REFUND_SHARE * 100)}% back.</b> Released within {promiseBusinessDays("seed")} business
            days of payment, {promiseBusinessDays("series_a")} at Series A and later. The clock pauses only while a reviewer waits on
            your answer.
          </li>
          <li>
            <b>Withdraw before release.</b> A full refund before the first gate is signed, half after.
          </li>
          <li>
            <b>One free re-review.</b> Fix the gaps the report names within {REREVIEW_WINDOW_DAYS} days and it is reviewed again at
            no charge.
          </li>
          <li>
            <b>The verdict isn’t for sale.</b> Paying never changes a score, and only the investors you choose see the report.
          </li>
        </ul>
      </div>
    </section>
  );
}
