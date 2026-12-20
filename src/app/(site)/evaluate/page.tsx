import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { EvaluateCta } from "@/components/evaluate/EvaluateCta";
import s from "@/components/evaluate/evaluate.module.css";
import { PageBand } from "@/components/site/PageBand";
import site from "@/components/site/site.module.css";
import { ButtonLink } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/States";
import { DIMENSION_IDS, DIMENSIONS, KILL_SWITCH_IDS } from "@/lib/evaluate/engine";
import { AI_DRAFT_TARGET_MINUTES, EVALUATION_DISCLAIMER, PRIVACY_NOTE, TIER_LABEL, TIER_SUMMARY } from "@/lib/evaluate/tiers";
import { integer, money } from "@/lib/format";
import { PLANS, PREMIUM_REVIEW_PRICES } from "@/lib/plans";

export const metadata: Metadata = {
  title: "Evaluate",
  description:
    "Score your round the way an investment committee will: eight dimensions, kill-switches, a bear case, an indicative valuation and the questions investors ask first, with every figure cited to its page.",
};

const premiumLow = Math.min(...PREMIUM_REVIEW_PRICES.map((p) => p.price));
const premiumHigh = Math.max(...PREMIUM_REVIEW_PRICES.map((p) => p.price));

/** The session-aware start button, with any secondary actions beside it. */
function Cta({ children }: { children?: ReactNode }) {
  return (
    <div className={s.cta}>
      <Suspense fallback={<Skeleton height={42} width={200} />}>
        <EvaluateCta />
      </Suspense>
      {children}
    </div>
  );
}

export default function EvaluatePage() {
  return (
    <>
      <PageBand kicker="Evaluate" title="See your round the way an investment committee will">
        Claude reads your deck, model and documents and cites every figure to its file and page. A fixed engine does every
        calculation: eight scored dimensions, kill-switches, a bear case, an indicative valuation and the questions investors
        will ask first.
      </PageBand>
      <div className={`wrap ${site.main} ${s.publicMain}`}>
        <section className={s.publicSection} aria-labelledby="how-title">
          <h2 id="how-title">How it works</h2>
          <ol className={s.steps}>
            <li>
              <h3>Upload your material</h3>
              <p>Your deck as a PDF, the financial model as Excel, PDF or CSV, and any documents an investor would ask for, including Word files.</p>
            </li>
            <li>
              <h3>Claude reads every page</h3>
              <p>It builds a claims register: each claim quoted from your material, with the file and page it came from.</p>
            </li>
            <li>
              <h3>The engine scores the round</h3>
              <p>
                Stage weights, caps for missing data, {integer(KILL_SWITCH_IDS.length)} kill-switches, the bear case and the
                valuation are calculated, never guessed. The draft is usually ready within {AI_DRAFT_TARGET_MINUTES} minutes.
              </p>
            </li>
          </ol>
          <Cta />
        </section>

        <section className={s.publicSection} aria-labelledby="tiers-title">
          <h2 id="tiers-title">Three levels of depth</h2>
          <div className={s.tiers}>
            <article className={s.tierCard} aria-labelledby="tier-snapshot">
              <h3 id="tier-snapshot">{TIER_LABEL.snapshot}</h3>
              <span className={s.tierPrice}>Free on every plan</span>
              <p>{TIER_SUMMARY.snapshot}</p>
            </article>
            <article className={s.tierCard} aria-labelledby="tier-pro">
              <h3 id="tier-pro">{TIER_LABEL.pro}</h3>
              <span className={s.tierPrice}>
                One a month with {PLANS.founder_pro.name}, <span className="num">{money(PLANS.founder_pro.monthly)}</span> a month
              </span>
              <p>{TIER_SUMMARY.pro}</p>
            </article>
            <article className={s.tierCard} aria-labelledby="tier-premium">
              <h3 id="tier-premium">{TIER_LABEL.premium}</h3>
              <span className={s.tierPrice}>
                <span className="num">{money(premiumLow)}</span> to <span className="num">{money(premiumHigh)}</span> per order, by
                stage
              </span>
              <p>{TIER_SUMMARY.premium}</p>
              <ul className={s.features}>
                {PREMIUM_REVIEW_PRICES.map((p) => (
                  <li key={p.stage}>
                    {p.stage}: <span className="num">{money(p.price)}</span>
                  </li>
                ))}
              </ul>
            </article>
          </div>
        </section>

        <section className={s.publicSection} aria-labelledby="scores-title">
          <h2 id="scores-title">What it scores</h2>
          <p className={s.muted}>
            Each dimension has its own sub-criteria with anchors for strong, adequate and weak, weighted by stage and sector.
            Founders are never scored on age, gender, nationality, school or presentation polish.
          </p>
          <ul className={s.dimList}>
            {DIMENSION_IDS.map((d) => (
              <li key={d}>
                <b>{d}</b> {DIMENSIONS[d].name}
              </li>
            ))}
          </ul>
          <p className={s.muted}>
            No valuation without a peer multiple and its source: the engine never guesses market multiples. Material it can’t
            read is listed in the report, never assumed.
          </p>
        </section>

        <section className={s.publicSection} aria-labelledby="start-title">
          <h2 id="start-title">Start with a free Snapshot</h2>
          <p className={s.muted}>
            {PRIVACY_NOTE} Want to find investors first? Try <Link href="/match">Match</Link>.
          </p>
          <Cta>
            <ButtonLink href="/#pricing" variant="secondary">
              See plans
            </ButtonLink>
          </Cta>
          <p className={s.small}>{EVALUATION_DISCLAIMER}</p>
        </section>
      </div>
    </>
  );
}
