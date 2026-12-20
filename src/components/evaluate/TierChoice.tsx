import Link from "next/link";
import type { ReactNode } from "react";
import { Pill } from "@/components/ui/Layout";
import { integer, money } from "@/lib/format";
import { PLANS, PREMIUM_REVIEW_PRICES } from "@/lib/plans";
import { TIER_LABEL, TIER_SUMMARY, type EvaluationTier } from "@/lib/evaluate/tiers";
import s from "./evaluate.module.css";

const PREMIUM_LOW = money(PREMIUM_REVIEW_PRICES[0].price);
const PREMIUM_HIGH = money(PREMIUM_REVIEW_PRICES[PREMIUM_REVIEW_PRICES.length - 1]!.price);

function Arrow() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

function Check() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function TierCard({
  href,
  tier,
  current,
  price,
  status,
  action,
}: {
  href: string;
  tier: EvaluationTier;
  current: boolean;
  price: ReactNode;
  /** A note that the tier can't be ordered right now; the card then reads as unavailable. */
  status?: string;
  action: string;
}) {
  return (
    <Link href={href} className={`${s.tierCard} ${s.tierLink}`} aria-current={current ? "true" : undefined} data-unavailable={status ? "true" : undefined}>
      <div className={s.tierHead}>
        <h2>{TIER_LABEL[tier]}</h2>
        {status ? <Pill tone="warn">{status}</Pill> : null}
      </div>
      <span className={s.tierPrice}>{price}</span>
      <p>{TIER_SUMMARY[tier]}</p>
      <span className={s.tierAction}>
        {current ? (
          <>
            <Check /> Selected
          </>
        ) : (
          <>
            {action} <Arrow />
          </>
        )}
      </span>
    </Link>
  );
}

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
  return (
    <nav aria-label="Evaluation tier" className={s.tiers}>
      <TierCard href={href("snapshot")} tier="snapshot" current={current === "snapshot"} price="Free on every plan" action="Choose Snapshot" />
      <TierCard
        href={href("pro")}
        tier="pro"
        current={current === "pro"}
        price={
          pro.unlocked ? (
            <>
              Included with {PLANS.founder_pro.name} · <span className="num">{integer(pro.left)}</span> left this month
            </>
          ) : (
            <>
              Included with {PLANS.founder_pro.name}, <span className="num">{money(PLANS.founder_pro.monthly)}</span> a month
            </>
          )
        }
        action="Choose Pro"
      />
      <TierCard
        href={href("premium")}
        tier="premium"
        current={current === "premium"}
        price={
          <>
            <span className="num">{PREMIUM_LOW}</span> to <span className="num">{PREMIUM_HIGH}</span> per order, by stage
          </>
        }
        status={premium.paymentsReady ? undefined : "Not available yet"}
        action={premium.paymentsReady ? "Choose Premium" : "See how Premium works"}
      />
    </nav>
  );
}
