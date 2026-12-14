import Link from "next/link";
import { integer, money } from "@/lib/format";
import { PLANS, PREMIUM_REVIEW_PRICES } from "@/lib/plans";
import { TIER_LABEL, TIER_SUMMARY, type EvaluationTier } from "@/lib/evaluate/tiers";
import s from "./evaluate.module.css";

const PREMIUM_RANGE = `${money(PREMIUM_REVIEW_PRICES[0].price)} to ${money(PREMIUM_REVIEW_PRICES[PREMIUM_REVIEW_PRICES.length - 1]!.price)} per order, by stage`;

/** Snapshot, Pro or Premium, as links so the choice is in the URL and the server renders the next step. */
export function TierChoice({
  slug,
  current,
  pro,
  premium,
}: {
  slug: string;
  current: EvaluationTier | null;
  pro: { unlocked: boolean; left: number };
  /** Premium is paid by card: false while Stripe isn't set up. */
  premium: { paymentsReady: boolean };
}) {
  const href = (tier: EvaluationTier) => `/w/${slug}/raise/evaluations/new?tier=${tier}`;
  const proPrice = pro.unlocked
    ? `Included with ${PLANS.founder_pro.name} · ${integer(pro.left)} left this month`
    : `Included with ${PLANS.founder_pro.name}, ${money(PLANS.founder_pro.monthly)} a month`;
  return (
    <nav aria-label="Evaluation tier" className={s.tiers}>
      <Link href={href("snapshot")} className={s.tierCard} aria-current={current === "snapshot" ? "true" : undefined}>
        <h2>{TIER_LABEL.snapshot}</h2>
        <span className={s.tierPrice}>Free on every plan</span>
        <p>{TIER_SUMMARY.snapshot}</p>
      </Link>
      <Link href={href("pro")} className={s.tierCard} aria-current={current === "pro" ? "true" : undefined}>
        <h2>{TIER_LABEL.pro}</h2>
        <span className={`${s.tierPrice} num`}>{proPrice}</span>
        <p>{TIER_SUMMARY.pro}</p>
      </Link>
      <Link href={href("premium")} className={s.tierCard} aria-current={current === "premium" ? "true" : undefined}>
        <h2>{TIER_LABEL.premium}</h2>
        <span className={`${s.tierPrice} num`}>{premium.paymentsReady ? PREMIUM_RANGE : "Card payments aren’t set up yet"}</span>
        <p>{TIER_SUMMARY.premium}</p>
      </Link>
    </nav>
  );
}
