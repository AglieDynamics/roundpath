import Image from "next/image";
import { AccessForm } from "@/components/landing/AccessForm";
import { BackToTop } from "@/components/landing/BackToTop";
import { ArrowIcon, CheckIcon, CrossIcon, LoopIcon } from "@/components/landing/icons";
import { LegalLinks } from "@/components/landing/LegalLinks";
import { Pricing } from "@/components/landing/Pricing";
import { SiteHeader } from "@/components/landing/SiteHeader";
import s from "@/components/landing/landing.module.css";
import { GATES, STAFF_ROLE_LABEL } from "@/lib/taxonomy";

const RAISE_FEATURES = [
  ["Investor pipeline", "Target to Committed on one board. Add from Match or your Shortlist in one click, with the score and its reasons."],
  ["Tracked deck links", "One link per investor. See who opened it, which pages they read and for how long. Set expiry, a password and downloads per link."],
  ["Submission tracker", "Every fund portal, accelerator and investor form in one list, with a reminder when nobody replies in 14 days."],
  ["Outreach log and tasks", "Emails, calls and meetings per investor, with next steps and a daily digest. Connect Gmail or Outlook, or log by hand."],
  ["Data room", "Financials, legal, cap table and product, shared per investor, watermarked with the viewer’s email and revoked in one click."],
  ["Round dashboard", "Target, committed, conversion between stages and median days to reply, exported to PDF for your board."],
] as const;

const PORTFOLIO_FEATURES = [
  ["Deal pipeline", "Inbound to Closed, with the Match score and Evaluate scorecard attached to every RoundPath intro. Pass reasons are kept."],
  ["Diligence workspace", "A checklist per deal where a named person signs each item, Evaluate Pro on any deck, and a draft IC memo in PDF and Word."],
  ["Positions and marks", "Equity, SAFEs, notes and tokens across currencies. SAFEs convert on the next priced round; mark history is never overwritten."],
  ["Founder updates", "Founders post MRR, burn, runway and headcount through a link, no login. Runway under six months is flagged."],
  ["Fund metrics", "TVPI, DPI, RVPI and gross and net IRR per vehicle. Every number opens the cash flows and marks behind it."],
  ["LP reporting", "Quarterly letters and capital account statements built from the same records, an LP portal and a send log."],
] as const;

const STATES = [
  ["Ordered", "Pick the tier, upload deck, model and documents."],
  ["AI draft", "Eight-dimension scorecard, valuation range and memo, in under 30 minutes."],
  ["In review", "Named reviewers sign gates G1 to G6. You see who holds each one."],
  ["Questions", "A reviewer can ask for evidence. The clock pauses until you answer."],
  ["Released", "Signed scorecard and memo, with reviewer names and any overrides."],
  ["Shared", "Send it to the investors you choose, each copy with a verification page."],
] as const;

const GATE_CHECKS: Record<string, string> = {
  G1: "Material complete, stage and sector rules right, conflicts of interest declared.",
  G2: "Each material claim in the deck matched to a source, or marked unverified.",
  G3: "Model mechanics, unit economics and assumptions against benchmarks.",
  G4: "Method choice, comparables, range and sensitivity.",
  G5: "Verdict and recommendation in the partner’s own words.",
  G6: "Nothing confidential from other clients; your permission to share.",
};

const ORDER_RULES = [
  "Premium is delivered in 5 business days from complete material, 10 at Series A and later. Miss it and 25% is refunded.",
  "One free re-review within 60 days, once you fix the gaps the report named.",
  "Withdraw before G1 is signed for a full refund; after that, 50%.",
  "The verdict is never changed for payment. Reviewers cannot see the price you paid.",
  "Every figure cites the file and page it came from. Any change to an AI score carries a written reason.",
  "One in ten released reports is re-read by a second partner.",
] as const;

const INTAKE = [
  ["Embed the form", "One script tag on your site, in your colours, or a hosted page at roundpath.tech/apply/your-fund.", "application.submitted"],
  ["Validate on submit", "Required fields, PDF deck, the domain resolves and matches the founder’s email, duplicates, and fit with your thesis.", "application.validated"],
  ["Score in 10 minutes", "A fit score against your thesis and an Evaluate Pro scorecard of the deck, every figure citing its page.", "application.scored"],
  ["Triage in Inbound", "Sorted by score. Pass with a template reply, ask for more, or move to Screening. Scores never auto-reject.", "deal.stage_changed"],
] as const;

const PHASES = [
  ["Weeks 1–6", "Paywall and Raise CRM", "Accounts, plans, the investor pipeline from Match, tracked deck links and the submission tracker.", "30 paying founders"],
  ["Weeks 7–12", "Paid evaluations", "File uploads, Premium orders, the named reviewer roster, gate timeline and verification pages.", "20 Premium orders delivered on time"],
  ["Weeks 13–18", "Portfolio and pitch intake", "Deal pipeline, embeddable form, validation and scoring, positions and founder update links.", "10 investor workspaces receiving applications"],
  ["Weeks 19–24", "API and LP reporting", "Public API with webhooks and a sandbox, HubSpot and Zapier, fund metrics, LP reporting and portal.", "3 investors integrated with their own site or CRM"],
] as const;

function FeatureList({ items }: { items: readonly (readonly [string, string])[] }) {
  return (
    <ul className={s.features}>
      {items.map(([title, text]) => (
        <li key={title}>
          <CheckIcon />
          <b>{title}</b>
          <span>{text}</span>
        </li>
      ))}
    </ul>
  );
}

export default function Home() {
  return (
    <>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <SiteHeader />

      <main id="main" tabIndex={-1}>
        <section className={s.hero} aria-labelledby="hero-title">
          <div className={`wrap ${s.heroGrid}`}>
            <div>
              <p className={s.heroKicker}>Raise CRM for founders · Portfolio for investors</p>
              <h1 id="hero-title">From first intro to closed round, on both sides of the table.</h1>
              <p className={s.heroLead}>
                Founders run the raise as a pipeline and buy evaluations investors trust. Investors run deal flow,
                diligence, positions and LP reporting in one place. Both work on the same investor graph, so every
                reply recorded on one side sharpens the matches on the other.
              </p>
              <div className={s.heroCtas}>
                <a href="#access" className={s.btn}>
                  Request early access <ArrowIcon />
                </a>
                <a href="#pricing" className={s.btnOnDark}>
                  See pricing
                </a>
              </div>
              <p className={s.heroNote}>14-day trial of Founder Pro or Investor Pro, no card needed.</p>
              <ul className={s.heroFacts}>
                <li>
                  <b>18,554</b>
                  <span>investors in the graph</span>
                </li>
                <li>
                  <b>6</b>
                  <span>signed human review gates</span>
                </li>
                <li>
                  <b>8</b>
                  <span>scored dimensions per deck</span>
                </li>
              </ul>
            </div>
            <div className={s.heroShot}>
              <Image
                src="/img/hero-laptop.png"
                alt="RoundPath on a laptop: Match ranking investors for a seed round, with the workspace and matching engine screens behind it"
                width={1748}
                height={1730}
                sizes="(max-width: 980px) 92vw, 600px"
                loading="eager"
                fetchPriority="high"
              />
            </div>
          </div>
        </section>

        <section id="workspaces" className={s.band} aria-labelledby="duo-title">
          <div className="wrap">
            <p className={s.kicker}>Two paid workspaces</p>
            <h2 id="duo-title" className={s.h2}>
              One investor graph, seen from both sides.
            </h2>
            <p className={s.lead}>
              Both workspaces sit on top of today’s free directory and matching, and reuse the same Matching
              Engine and Evaluate module. A founder’s submission and an investor’s deal are the same record seen
              from two sides.
            </p>
            <div className={s.duo}>
              <article className={s.side} aria-labelledby="duo-raise">
                <div className={s.sideTop}>
                  <div>
                    <h3 id="duo-raise">Raise CRM</h3>
                    <p className={s.sideFor}>For founders raising pre-seed to Series A, and their advisers.</p>
                  </div>
                  <span className={s.tag}>Founder Pro</span>
                </div>
                <dl className={s.dl}>
                  <dt>Job to be done</dt>
                  <dd>Run the raise as a pipeline and buy evaluations that investors trust.</dd>
                  <dt>Core modules</dt>
                  <dd>Investor pipeline, tracked deck links, outreach log, data room, evaluation orders with human review.</dd>
                  <dt>Starts from</dt>
                  <dd>Your Match results and Shortlist, so there is no list to import.</dd>
                </dl>
                <a href="#raise" className={s.btnGhost}>
                  Explore Raise CRM
                </a>
              </article>
              <article className={s.side} aria-labelledby="duo-portfolio">
                <div className={s.sideTop}>
                  <div>
                    <h3 id="duo-portfolio">Portfolio</h3>
                    <p className={s.sideFor}>For angels, syndicate leads, emerging VC managers and family offices.</p>
                  </div>
                  <span className={s.tag}>Investor Pro · Fund</span>
                </div>
                <dl className={s.dl}>
                  <dt>Job to be done</dt>
                  <dd>Run deal flow, diligence, positions and LP reporting in one place.</dd>
                  <dt>Core modules</dt>
                  <dd>Deal pipeline, pitch intake with scoring, diligence, positions and marks, KPIs, LP reporting, co-invest.</dd>
                  <dt>Built for</dt>
                  <dd>Funds under €100M that run on spreadsheets today.</dd>
                </dl>
                <a href="#portfolio" className={s.btnGhost}>
                  Explore Portfolio
                </a>
              </article>
            </div>
            <div className={s.loop}>
              <LoopIcon />
              <p>
                Every reply, pass and investment recorded in either workspace retrains the response model and the
                investor-intent layer that rank the next match, without sharing anyone’s content.
              </p>
            </div>
          </div>
        </section>

        <section id="raise" className={`${s.band} ${s.zone}`} aria-labelledby="raise-title">
          <div className={`wrap ${s.split}`}>
            <div>
              <p className={s.kicker}>Raise CRM · for founders</p>
              <h2 id="raise-title" className={s.h2}>
                Know who has your deck, who read it and who to chase.
              </h2>
              <p className={s.lead}>
                Turn the round into a pipeline you can manage: who opened the deck, who replied, and which paid
                evaluation backs the numbers.
              </p>
              <FeatureList items={RAISE_FEATURES} />
            </div>
            <div className={s.photo}>
              <Image
                src="/img/work.jpg"
                alt="Founder working at a laptop in a busy startup office"
                fill
                sizes="(max-width: 900px) 92vw, 600px"
              />
            </div>
          </div>
        </section>

        <section id="evaluations" className={`${s.band} ${s.dark}`} aria-labelledby="eval-title">
          <div className="wrap">
            <div className={`${s.split} ${s.splitRev}`}>
              <div className={s.photo}>
                <Image
                  src="/img/verify.jpg"
                  alt="Two colleagues reviewing work on a laptop in front of a large screen"
                  fill
                  sizes="(max-width: 900px) 92vw, 600px"
                />
              </div>
              <div>
                <p className={s.kicker}>Evaluations with human review</p>
                <h2 id="eval-title" className={s.h2}>
                  An evaluation investors can check, signed by named reviewers.
                </h2>
                <p className={s.lead}>
                  Claude reads your material and drafts the scorecard; a fixed engine does every calculation. For
                  Premium, six named reviewers sign in order before anything is released, and you see every step.
                </p>
              </div>
            </div>

            <div className={s.tiers}>
              <article className={s.tier}>
                <h3>Snapshot</h3>
                <p className={s.tierPrice}>Free</p>
                <p>Grade and your top gaps, straight away.</p>
              </article>
              <article className={s.tier}>
                <h3>Pro</h3>
                <p className={s.tierPrice}>Included monthly with Founder Pro</p>
                <p>Full scorecard, red flags, valuation range and memo, every figure cited to its page.</p>
              </article>
              <article className={s.tierHl}>
                <h3>Premium</h3>
                <p className={s.tierPrice}>€1,500 to €3,500 per order, by stage</p>
                <p>Everything in Pro, signed through six human review gates, with reviewer Q&amp;A.</p>
              </article>
            </div>

            <ol className={s.states} aria-label="What happens to an order">
              {STATES.map(([title, text]) => (
                <li key={title}>
                  <b>{title}</b>
                  <span>{text}</span>
                </li>
              ))}
            </ol>

            <div className={s.gates}>
              {GATES.map((g) => (
                <article key={g.id} className={s.gate} aria-labelledby={`gate-${g.id}`}>
                  <div className={s.gateHead}>
                    <span className={s.gateId}>{g.id}</span>
                    <div>
                      <b id={`gate-${g.id}`}>{g.name}</b>
                      <div className={s.role}>Signed by the {STAFF_ROLE_LABEL[g.role].toLowerCase()}</div>
                    </div>
                  </div>
                  <p>{GATE_CHECKS[g.id]}</p>
                  <span className={s.time}>
                    {g.targetDays === 0
                      ? "Same day"
                      : g.targetDays === 1
                        ? "1 business day"
                        : `1 to ${g.targetDays} business days`}
                  </span>
                </article>
              ))}
            </div>

            <ul className={s.rules}>
              {ORDER_RULES.map((rule) => (
                <li key={rule}>
                  <CheckIcon />
                  {rule}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="portfolio" className={s.band} aria-labelledby="port-title">
          <div className="wrap">
            <div className={`${s.split} ${s.splitTop}`}>
              <div>
                <p className={s.kicker}>Portfolio · for investors</p>
                <h2 id="port-title" className={s.h2}>
                  Every deal from first intro to exit, and the LP report built from it.
                </h2>
                <p className={s.lead}>
                  The gap between full fund administration and institutional, demo-only tools. One workspace where
                  diligence, positions and LP reporting come from the same records.
                </p>
                <FeatureList items={PORTFOLIO_FEATURES} />
              </div>
              <figure className={`${s.metrics} ${s.sticky}`} aria-label="Preview of fund metrics and portfolio KPIs">
                <div className={s.metricsHead}>
                  <b>Fund I · 2024 vintage</b>
                  <span className={s.small}>Marks as of 30 Sep 2026</span>
                </div>
                <div className={s.tiles}>
                  <div className={s.tile}>
                    <b>1.84×</b>
                    <span>TVPI</span>
                  </div>
                  <div className={s.tile}>
                    <b>0.31×</b>
                    <span>DPI</span>
                  </div>
                  <div className={s.tile}>
                    <b>1.53×</b>
                    <span>RVPI</span>
                  </div>
                  <div className={s.tile}>
                    <b>18.2%</b>
                    <span>Net IRR</span>
                  </div>
                </div>
                <div className={s.rows}>
                  {[
                    { name: "B2B data platform", meta: "MRR €182K, +9% m/m", width: 78, flag: "On track", ok: true },
                    { name: "Climate hardware", meta: "Runway 5 months", width: 34, flag: "Runway < 6 mo", ok: false },
                    { name: "Fintech API", meta: "Update overdue 12 days", width: 52, flag: "Update due", ok: false },
                  ].map((r) => (
                    <div key={r.name} className={s.row}>
                      <span>{r.name}</span>
                      <em>{r.meta}</em>
                      <span className={s.bar} aria-hidden="true">
                        <i style={{ width: `${r.width}%` }} />
                      </span>
                      <span className={r.ok ? s.flagOk : s.flag}>{r.flag}</span>
                    </div>
                  ))}
                </div>
                <figcaption className={s.small}>Sample data for illustration.</figcaption>
              </figure>
            </div>

            <h3 className={s.subHead}>
              Pitch intake: every application checked and scored before you read it.
            </h3>
            <ol className={s.intake}>
              {INTAKE.map(([title, text, event], i) => (
                <li key={title}>
                  <span className={s.step}>{i + 1}</span>
                  <b>{title}</b>
                  <span>{text}</span>
                  <code>{event}</code>
                </li>
              ))}
            </ol>
            <p className={`${s.small} ${s.intakeNote}`}>
              Applications flow into Portfolio, or into your own CRM through the REST API and signed webhooks.
              Hosted form on Investor Pro; API, webhooks and the embeddable form on Investor Fund. Founders see what
              you receive and consent before they submit.
            </p>
          </div>
        </section>

        <section id="pricing" className={`${s.band} ${s.zone}`} aria-labelledby="pricing-title">
          <div className="wrap">
            <Pricing />
          </div>
        </section>

        <section className={s.band} aria-labelledby="trust-title">
          <div className="wrap">
            <p className={s.kicker}>Trust by design</p>
            <h2 id="trust-title" className={s.h2}>
              Software, not an adviser.
            </h2>
            <p className={s.lead}>
              RoundPath sells software and evaluation reports. Regulated pieces such as fund administration, SPV
              formation, KYC and banking come through licensed partners.
            </p>
            <div className={s.trust}>
              <article className={s.trustCard}>
                <h3>What RoundPath will not do</h3>
                <ul className={`${s.trustList} ${s.no}`}>
                  <li>
                    <CrossIcon />
                    Recommend that anyone invest, or take a fee linked to a deal closing.
                  </li>
                  <li>
                    <CrossIcon />
                    Form funds or SPVs, run KYC, or move or hold money. Co-invest and capital calls are records only.
                  </li>
                  <li>
                    <CrossIcon />
                    Publish or sell a founder’s deck, data or evaluation to anyone the founder did not choose.
                  </li>
                  <li>
                    <CrossIcon />
                    Use private uploads to train models.
                  </li>
                </ul>
              </article>
              <article className={s.trustCard}>
                <h3>How your data is handled</h3>
                <ul className={`${s.trustList} ${s.yes}`}>
                  <li>
                    <CheckIcon />
                    <span>
                      <b>EU hosting.</b> Customer data stays in the EU.
                    </span>
                  </li>
                  <li>
                    <CheckIcon />
                    <span>
                      <b>Encrypted.</b> TLS 1.2 or later in transit, AES-256 at rest.
                    </span>
                  </li>
                  <li>
                    <CheckIcon />
                    <span>
                      <b>Controlled access.</b> Two-factor sign-in, roles per workspace, an audit log of every view,
                      download, export and AI action, kept 7 years.
                    </span>
                  </li>
                  <li>
                    <CheckIcon />
                    <span>
                      <b>GDPR.</b> Data processing agreement, export and deletion on request, a published
                      sub-processor list. SOC 2 Type I is planned within 12 months of launch.
                    </span>
                  </li>
                </ul>
              </article>
            </div>
          </div>
        </section>

        <section id="roadmap" className={`${s.band} ${s.zone}`} aria-labelledby="road-title">
          <div className="wrap">
            <p className={s.kicker}>Roadmap</p>
            <h2 id="road-title" className={s.h2}>
              Shipping in four phases, each one earned.
            </h2>
            <p className={s.lead}>
              About 24 weeks in all. Each phase ends with paying customers before the next one starts.
            </p>
            <ol className={s.road}>
              {PHASES.map(([weeks, title, text, gate]) => (
                <li key={title}>
                  <span className={s.weeks}>{weeks}</span>
                  <h3>{title}</h3>
                  <p>{text}</p>
                  <p className={s.gateLine}>Moves on at: {gate}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="access" className={s.band} aria-labelledby="access-title">
          <div className={`wrap ${s.access}`}>
            <div>
              <p className={s.kicker}>Early access</p>
              <h2 id="access-title" className={s.h2}>
                Be one of the first teams on RoundPath.
              </h2>
              <p className={s.lead}>
                We are onboarding founders and investors in small groups while each phase ships. Tell us who you
                are and what you want to run first.
              </p>
              <ul className={s.accessPoints}>
                <li>
                  <CheckIcon />
                  <span>
                    <b>Founders</b> start with the Raise CRM and a 14-day Founder Pro trial.
                  </span>
                </li>
                <li>
                  <CheckIcon />
                  <span>
                    <b>Investors</b> start with Portfolio and a 14-day Investor Pro trial, or a demo for Investor
                    Fund.
                  </span>
                </li>
                <li>
                  <CheckIcon />
                  <span>
                    <b>No card</b> for the trial. Your data stays yours, with a full export at any time.
                  </span>
                </li>
              </ul>
            </div>
            <AccessForm />
          </div>
        </section>
      </main>

      <footer className={s.footer}>
        <div className="wrap">
          <div className={s.footRow}>
            <a href="#main" className={s.logo} aria-label="RoundPath.tech, back to the top of the page">
              <Image src="/brand/mark.png" alt="" width={30} height={30} />
              <span>
                RoundPath<span className={s.tech}>.tech</span>
              </span>
            </a>
            <nav className={s.footNav} aria-label="Footer">
              <a href="#raise">Raise CRM</a>
              <a href="#evaluations">Evaluations</a>
              <a href="#portfolio">Portfolio</a>
              <a href="#pricing">Pricing</a>
              <a href="#access">Early access</a>
            </nav>
          </div>
          <div className={s.legal}>
            <p>
              RoundPath is a software provider. It does not form funds, hold client money, arrange deals or advise
              on investments. Every evaluation report is an opinion on the material provided, not investment advice
              or a valuation for accounting or tax.
            </p>
            <p>© RoundPath.tech</p>
            <LegalLinks />
          </div>
        </div>
      </footer>
      <BackToTop />
    </>
  );
}
