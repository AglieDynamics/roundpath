import Link from "next/link";
import { integer, money } from "@/lib/format";
import { PLANS } from "@/lib/plans";
import { TIER_LABEL, TIER_SUMMARY, type FounderTier } from "@/lib/evaluate/tiers";
import s from "./evaluate.module.css";

/** Snapshot or Pro, as links so the choice is in the URL and the server renders the next step. */
export function TierChoice({
  slug,
  current,
  pro,
}: {
  slug: string;
  current: FounderTier | null;
  pro: { unlocked: boolean; left: number };
}) {
  const href = (tier: FounderTier) => `/w/${slug}/raise/evaluations/new?tier=${tier}`;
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
    </nav>
  );
}
