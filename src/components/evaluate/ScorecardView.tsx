import { CONFIDENCE_LABEL, type KillSwitchOutcome } from "@/lib/evaluate/engine";
import { rate, runwayText } from "@/lib/evaluate/memo";
import type { ReleasedReview } from "@/lib/evaluate/premium";
import type { CitationView, EvaluationView, FigureView, OverrideView } from "@/lib/evaluate/view";
import { dateTime, integer, money, multiple, percent } from "@/lib/format";
import { CopyMemoButton } from "./CopyMemoButton";
import s from "./evaluate.module.css";

/**
 * The evaluation scorecard. Server-rendered; only the Copy button runs on the client.
 *
 * Props (stable, reused by the review and portfolio flows):
 * - `view`: from `toEvaluationView(evaluationRow, overrides)` in `@/lib/evaluate/view`.
 *   Snapshot views (`view.detail === null`) render the grade and top gaps only.
 * - `linkCitations`: when true, "file, page N" citations link to `/api/files/[id]#page=N`,
 *   which opens the file for signed-in members of the order's workspace. Leave it off where
 *   the reader is not a member (shared reports, verification pages).
 * - `review` (optional): the signed review record of a released Premium report, from
 *   `loadReleasedReview` in `@/lib/evaluate/premium-orders`. Shows each gate's signer and
 *   date, the partner's recommendation and verdict, and every score override with its reason.
 */
export function ScorecardView({
  view,
  linkCitations = false,
  review,
}: {
  view: EvaluationView;
  linkCitations?: boolean;
  review?: ReleasedReview;
}) {
  const { detail } = view;
  // Heading ids are unique per evaluation, so two scorecards can share a page.
  const id: SectionId = (name) => `ev-${view.evaluationId}-${name}`;
  return (
    <article className={s.scorecard} aria-label={`${view.tierLabel} evaluation of ${view.company}`}>
      <Summary view={view} />
      {review ? <SignedReview id={id} review={review} overrides={detail?.overrides ?? []} /> : null}
      {detail === null ? (
        <section className={s.section} aria-labelledby={id("gaps")}>
          <h2 id={id("gaps")}>Top gaps to fix</h2>
          <Gaps view={view} linkCitations={linkCitations} />
          <p className={s.muted}>
            Pro adds the evidence behind every score with its file and page, sheet or paragraph, red flags, the bear case, an indicative
            valuation, diligence questions and an IC memo.
          </p>
        </section>
      ) : (
        <>
          <section className={s.section} aria-labelledby={id("gaps")}>
            <h2 id={id("gaps")}>Top gaps</h2>
            <Gaps view={view} linkCitations={linkCitations} />
          </section>
          <Dimensions id={id} detail={detail} linkCitations={linkCitations} overridesShownAbove={review !== undefined} />
          <KillSwitches id={id} detail={detail} linkCitations={linkCitations} />
          {detail.redFlags.length > 0 ? (
            <section className={s.section} aria-labelledby={id("flags")}>
              <h2 id={id("flags")}>Red flags</h2>
              <ul className={s.list}>
                {detail.redFlags.map((f) => (
                  <li key={f.text}>
                    <span>{f.text}</span>
                    <Citations citations={f.citations} link={linkCitations} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <Metrics id={id} detail={detail} currency={view.currency} />
          <ValuationSection id={id} detail={detail} currency={view.currency} />
          <Figures id={id} detail={detail} currency={view.currency} linkCitations={linkCitations} />
          {detail.claimsToVerify.length > 0 ? (
            <section className={s.section} aria-labelledby={id("verify")}>
              <h2 id={id("verify")}>Claims to verify</h2>
              <ul className={s.list}>
                {detail.claimsToVerify.map(({ claim, reason }) => (
                  <li key={claim.id}>
                    <b>{claim.claim}</b>
                    <span className={s.muted}>{reason}</span>
                    <Citations citations={[toCitation(claim)]} link={linkCitations} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {detail.questions.length > 0 ? (
            <section className={s.section} aria-labelledby={id("questions")}>
              <h2 id={id("questions")}>Diligence questions</h2>
              <ol className={s.questions}>
                {detail.questions.map((q) => (
                  <li key={q.question}>
                    <span className={s.question}>
                      <span className={q.priority === "P1" ? `${s.tag} ${s.tagDanger}` : s.tag}>{q.priority}</span>
                      <span className={s.tag}>{q.dimensionName ?? q.dimension}</span>
                      <span>{q.question}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
          <ClaimsRegister id={id} detail={detail} linkCitations={linkCitations} />
        </>
      )}
      {view.unread.length > 0 ? (
        <section className={s.section} aria-labelledby={id("unread")}>
          <h2 id={id("unread")}>Material not read in full</h2>
          <p className={s.muted}>
            These files, or the parts of them listed, are attached to the order but were not read, so nothing in them counts.
          </p>
          <ul className={s.list}>
            {view.unread.map((f) => (
              <li key={f.id}>
                <b>{f.fileName}</b>
                <span className={s.muted}>{f.reason}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className={s.section} aria-labelledby={id("memo")}>
        <div className={s.sectionHead}>
          <h2 id={id("memo")}>{detail === null ? "Summary" : "IC memo"}</h2>
          <div className={s.memoActions}>
            <CopyMemoButton text={view.memoText} />
          </div>
        </div>
        <div className={s.memo} tabIndex={0} aria-label="Memo text">
          <div>
            <b>{view.memo.title}</b>
            <p className={s.small}>{view.memo.subtitle}</p>
          </div>
          {view.memo.sections.map((section) => (
            <div key={section.heading}>
              <h3>{section.heading}</h3>
              <ul>
                {section.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <p className={s.disclaimer}>{view.disclaimer}</p>
      </section>
    </article>
  );
}

function toCitation(c: { id: string; fileId: string; fileName: string; page: number | null; label: string }): CitationView {
  return { claimId: c.id, fileId: c.fileId, fileName: c.fileName, page: c.page, label: c.label };
}

function Citations({ citations, link }: { citations: CitationView[]; link: boolean }) {
  if (citations.length === 0) return null;
  const unique = [...new Map(citations.map((c) => [c.label, c])).values()];
  return (
    <span className={s.citations}>
      {unique.map((c) =>
        link ? (
          <a key={c.label} href={`/api/files/${c.fileId}${c.page === null ? "" : `#page=${c.page}`}`} target="_blank" rel="noopener">
            {c.label}
          </a>
        ) : (
          <span key={c.label}>{c.label}</span>
        ),
      )}
    </span>
  );
}

const RING_RADIUS = 46;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

function GradeRing({ id, grade, score }: { id: string; grade: string; score: number }) {
  const gradient = `grade-${id}`;
  const filled = (Math.max(0, Math.min(score, 100)) / 100) * RING_LENGTH;
  return (
    <div className={s.ring}>
      <svg viewBox="0 0 112 112" aria-hidden="true">
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" className={s.stopCyan} />
            <stop offset="50%" className={s.stopBlue} />
            <stop offset="100%" className={s.stopPurple} />
          </linearGradient>
        </defs>
        <circle className={s.ringTrack} cx="56" cy="56" r={RING_RADIUS} />
        <circle
          className={s.ringValue}
          cx="56"
          cy="56"
          r={RING_RADIUS}
          stroke={`url(#${gradient})`}
          strokeDasharray={`${filled} ${RING_LENGTH}`}
        />
      </svg>
      <div className={s.ringLabel}>
        <b>{grade}</b>
        <span className="num">{integer(score)} / 100</span>
      </div>
    </div>
  );
}

function Summary({ view }: { view: EvaluationView }) {
  const penalty =
    view.lowConfidenceCount > 0
      ? `, less ${integer(view.lowConfidenceCount * 5)} for ${integer(view.lowConfidenceCount)} low-confidence dimension${view.lowConfidenceCount === 1 ? "" : "s"}`
      : "";
  return (
    <header className={s.summary}>
      <GradeRing id={view.evaluationId} grade={view.grade} score={view.score} />
      <div className={s.summaryText}>
        <p className={s.summaryMeta}>
          {view.company} · {view.stageLabel} · {view.tierLabel}
        </p>
        <p className={s.recommendation}>{view.recommendationLabel}</p>
        <p className={s.small}>
          Grade {view.grade}, {integer(view.score)} out of 100 (weighted <span className="num">{integer(view.weightedScore)}</span>
          {penalty}).
        </p>
        <div className={s.summaryTags}>
          <span className={s.tag}>{view.reviewLabel}</span>
        </div>
      </div>
      {view.notes.length > 0 ? (
        <ul className={s.notes}>
          {view.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}
    </header>
  );
}

/** Who signed each gate and when, the partner's recommendation and verdict, and every score change with its reason. */
function SignedReview({ id, review, overrides }: { id: SectionId; review: ReleasedReview; overrides: OverrideView[] }) {
  const partner = review.signatures.find((sig) => sig.gate === "G5");
  return (
    <section className={s.section} aria-labelledby={id("review")}>
      <div className={s.sectionHead}>
        <h2 id={id("review")}>Signed review</h2>
        <span className={`${s.small} num`}>Released {dateTime(review.releasedAt)}</span>
      </div>
      {review.verdictLabel || review.recommendation ? (
        <figure className={s.verdict}>
          {review.verdictLabel ? <p className={s.recommendation}>Partner’s verdict: {review.verdictLabel}</p> : null}
          {review.recommendation ? <blockquote className={s.quote}>{review.recommendation}</blockquote> : null}
          {partner ? (
            <figcaption className={s.small}>
              {partner.signerName}, {partner.roleLabel.toLowerCase()}, {partner.gate} {partner.name}
            </figcaption>
          ) : null}
        </figure>
      ) : null}
      <ol className={s.signatures} aria-label="Gate signatures">
        {review.signatures.map((sig) => (
          <li key={sig.gate}>
            <span className={s.gateId}>{sig.gate}</span>
            <span className={s.gateText}>
              <b>{sig.signerName}</b>
              <span className={s.small}>
                {sig.roleLabel} · {sig.name}
              </span>
            </span>
            <span className={`${s.small} num`}>Signed {dateTime(sig.signedAt)}</span>
          </li>
        ))}
      </ol>
      {overrides.length > 0 ? (
        <div className={s.overrides}>
          <h3>Score changes by reviewers</h3>
          <ul className={s.list}>
            {overrides.map((o) => (
              <li key={`${o.dimension}-${o.criterionId}-${o.at.getTime()}`}>
                <b>
                  {o.criterionId} {o.criterionName}: <span className="num">{o.from}</span> to <span className="num">{o.to}</span>
                </b>
                <span>{o.reason}</span>
                <span className={`${s.small} num`}>
                  {o.gate}, {dateTime(o.at)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className={s.small}>No reviewer changed a score from the AI draft.</p>
      )}
    </section>
  );
}

function Gaps({ view, linkCitations }: { view: EvaluationView; linkCitations: boolean }) {
  if (view.topGaps.length === 0) return <p className={s.muted}>No gaps: every criterion has evidence and scores above 2.</p>;
  return (
    <ol className={s.gaps}>
      {view.topGaps.map((g) => (
        <li key={g.key} data-severity={g.severity}>
          <span>{g.text}</span>
          <Citations citations={g.citations} link={linkCitations} />
        </li>
      ))}
    </ol>
  );
}

type Detail = NonNullable<EvaluationView["detail"]>;
type SectionId = (name: string) => string;

function Dimensions({
  id,
  detail,
  linkCitations,
  overridesShownAbove,
}: {
  id: SectionId;
  detail: Detail;
  linkCitations: boolean;
  /** The signed review already lists every override with its reason. */
  overridesShownAbove: boolean;
}) {
  return (
    <section className={s.section} aria-labelledby={id("dims")}>
      <div className={s.sectionHead}>
        <h2 id={id("dims")}>Eight dimensions</h2>
        <span className={s.small}>Open a dimension for its sub-scores and evidence.</span>
      </div>
      <div className={s.dims}>
        {detail.dimensions.map((d) => (
          <details key={d.id} className={s.dim}>
            <summary className={s.dimSummary}>
              <span className={s.dimName}>
                {d.id} {d.name}
                {d.unstable ? <span className={`${s.tag} ${s.tagWarn}`}>Unstable across two runs</span> : null}
              </span>
              <span className={s.bar} aria-hidden="true">
                <i style={{ width: `${Math.round(d.score)}%` }} />
              </span>
              <span className={`${s.dimScore} num`} aria-label={`Score ${integer(d.score)} out of 100`}>
                {integer(d.score)}
              </span>
              <span className={`${s.dimMeta} num`} data-low={d.confidence === "low" ? "" : undefined}>
                {CONFIDENCE_LABEL[d.confidence]} confidence ·{" "}
                {percent(d.weight, { ratio: true, digits: 0 })}
              </span>
            </summary>
            <div className={s.dimBody}>
              <ol className={s.subs}>
                {d.subScores.map((sub) => (
                  <li key={sub.id} className={s.sub}>
                    <span className={s.subId}>{sub.id}</span>
                    <span className={s.subScore}>{sub.score === null ? "–" : `${sub.countedScore}/5`}</span>
                    <div className={s.subText}>
                      <b>{sub.name}</b>
                      <span>{sub.evidence}</span>
                      <div className={s.subTags}>
                        <span className={s.tag}>{sub.statusLabel}</span>
                        {sub.overridden ? (
                          <span className={`${s.tag} ${s.tagAccent}`}>Reviewer override</span>
                        ) : sub.dataStatus !== "present" ? (
                          <span className={`${s.tag} ${s.tagWarn}`}>{sub.dataStatusLabel}</span>
                        ) : null}
                        {sub.capped && sub.score !== null && sub.score > sub.countedScore ? (
                          <span className={`${s.tag} ${s.tagWarn}`}>Capped from {sub.score}</span>
                        ) : null}
                      </div>
                      <Citations citations={sub.citations} link={linkCitations} />
                    </div>
                  </li>
                ))}
              </ol>
              {d.strengths.length > 0 ? (
                <div>
                  <b className={s.small}>Strengths</b>
                  <ul className={s.strengths}>
                    {d.strengths.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </details>
        ))}
      </div>
      {detail.overrides.length > 0 && !overridesShownAbove ? (
        <p className={s.small}>
          Reviewer changes:{" "}
          {detail.overrides.map((o) => `${o.criterionId} ${o.criterionName} ${o.from} to ${o.to} (${o.gate}: ${o.reason})`).join("; ")}
        </p>
      ) : null}
    </section>
  );
}

const RESULT_TAG: Record<KillSwitchOutcome, string | undefined> = { pass: s.tagOk, fail: s.tagDanger, untested: s.tagWarn, not_applicable: undefined };

function KillSwitches({ id, detail, linkCitations }: { id: SectionId; detail: Detail; linkCitations: boolean }) {
  return (
    <section className={s.section} aria-labelledby={id("switches")}>
      <h2 id={id("switches")}>Kill-switches</h2>
      <ul className={s.switches}>
        {detail.killSwitches.map((k) => (
          <li key={k.id} className={s.switch}>
            <b>{k.id}</b>
            <span>
              <span className={[s.tag, RESULT_TAG[k.result]].filter(Boolean).join(" ")}>{k.resultLabel}</span>
            </span>
            <div>
              <span>
                {k.label}.{" "}
                <span className={s.muted}>
                  {k.evidence} {k.effect === "force_pass" ? "A fail forces Pass." : "A fail caps the grade at C."}
                </span>
              </span>
              <Citations citations={k.citations} link={linkCitations} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Metrics({ id, detail, currency }: { id: SectionId; detail: Detail; currency: string }) {
  const { metrics: m, bearCase: b } = detail;
  const tiles: { label: string; value: string }[] = [
    { label: "Runway after the round", value: m.runway ? (m.runway.funded ? "Funded" : `${m.runway.months.toFixed(1)} mo`) : "–" },
    { label: "Lowest cash on plan", value: money(m.cashTrough, currency) },
    { label: "Burn multiple, Year 1", value: multiple(m.burnMultiple) },
    { label: "CAC payback", value: m.paybackMonths === null ? "–" : `${m.paybackMonths.toFixed(1)} mo` },
    { label: "LTV:CAC on gross margin", value: m.ltvToCac === null ? "–" : `${m.ltvToCac.toFixed(1)}:1` },
  ];
  if (b) {
    tiles.push(
      { label: "Bear-case runway", value: b.runway.funded ? "Funded" : `${b.runway.months.toFixed(1)} mo` },
      { label: "Bear-case lowest cash", value: money(b.cashTrough, currency) },
      {
        label: "Breakeven, plan to bear case",
        value: `${b.breakevenYearBase === null ? "None" : `Y${b.breakevenYearBase}`} → ${b.breakevenYearBear === null ? "none" : `Y${b.breakevenYearBear}`}`,
      },
    );
  }
  return (
    <section className={s.section} aria-labelledby={id("metrics")}>
      <h2 id={id("metrics")}>Recomputed metrics and bear case</h2>
      <div className={s.tiles}>
        {tiles.map((t) => (
          <div key={t.label} className={s.tile}>
            <b>{t.value}</b>
            <span>{t.label}</span>
          </div>
        ))}
      </div>
      <p className={s.small}>
        {b
          ? `Bear case: revenue 30% below plan every year, costs unchanged; runway ${runwayText(b.runway)}.${b.fragile ? " Fragile: under 9 months of runway." : ""}`
          : "No plan figures were given, so runway and the bear case were not calculated."}
      </p>
    </section>
  );
}

function ValuationSection({ id, detail, currency }: { id: SectionId; detail: Detail; currency: string }) {
  const v = detail.valuation;
  return (
    <section className={s.section} aria-labelledby={id("valuation")}>
      <h2 id={id("valuation")}>Indicative valuation</h2>
      {v === null ? (
        <p className={s.muted}>
          {detail.valuationMissing === "no_plan"
            ? "No valuation: it needs the five-year plan."
            : "No valuation: add a peer EV/revenue multiple and its source. The engine never guesses market multiples."}
        </p>
      ) : (
        <>
          <p className={s.range}>
            {money(v.low, currency)} to {money(v.high, currency)}
          </p>
          <div className={s.tableWrap}>
            <table className={s.table}>
              <thead>
                <tr>
                  <th scope="col">Method</th>
                  <th scope="col" className={s.right}>
                    Pre-money
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    Peer multiple {multiple(v.peerMultiple)} less a {percent(v.discount, { ratio: true, digits: 0 })} private-company
                    discount, on Year 2 revenue
                  </td>
                  <td className={s.right}>{money(v.peerMethod, currency)}</td>
                </tr>
                <tr>
                  <td>Venture capital method, {rate(v.hurdleRate)} target return, two dilutive rounds</td>
                  <td className={s.right}>{money(v.vcMethod, currency)}</td>
                </tr>
                <tr>
                  <td>
                    DCF at the same rate
                    {v.terminalValueShare !== null && v.terminalValueShare > 0.85 ? " (terminal value over 85%)" : ""}
                  </td>
                  <td className={s.right}>{money(v.dcf, currency)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className={s.small}>
            Midpoint {money(v.mid, currency)}.
            {v.spread !== null && v.spread > 0.5 ? " The methods spread more than half the midpoint, so treat the range as low confidence." : ""}
            {v.askVsMid !== null ? ` The ask is ${v.askVsMid >= 0 ? "+" : ""}${percent(v.askVsMid, { ratio: true, digits: 0 })} against the midpoint.` : ""}{" "}
            Multiple source: {v.source}.
          </p>
        </>
      )}
    </section>
  );
}

function figureValue(f: FigureView, currency: string): string {
  switch (f.format) {
    case "money":
      return money(f.value, currency);
    case "thousands":
      return money(f.value * 1000, currency);
    case "fraction":
      return percent(f.value, { ratio: true, digits: 1 });
    case "multiple":
      return multiple(f.value);
  }
}

function Figures({ id, detail, currency, linkCitations }: { id: SectionId; detail: Detail; currency: string; linkCitations: boolean }) {
  if (detail.figures.length === 0) return null;
  return (
    <section className={s.section} aria-labelledby={id("figures")}>
      <div className={s.sectionHead}>
        <h2 id={id("figures")}>Figures used</h2>
        <span className={s.small}>
          {detail.inputsOrigin === "founder" ? "Entered and confirmed by the founder." : "Read from the material by Claude, each from a cited passage."}
        </span>
      </div>
      <div className={s.tableWrap}>
        <table className={s.table}>
          <thead>
            <tr>
              <th scope="col">Figure</th>
              <th scope="col" className={s.right}>
                Value
              </th>
              <th scope="col">Source</th>
            </tr>
          </thead>
          <tbody>
            {detail.figures.map((f) => (
              <tr key={f.label}>
                <td>{f.label}</td>
                <td className={s.right}>{figureValue(f, currency)}</td>
                <td>{f.citation ? <Citations citations={[f.citation]} link={linkCitations} /> : <span className={s.small}>Founder</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ClaimsRegister({ id, detail, linkCitations }: { id: SectionId; detail: Detail; linkCitations: boolean }) {
  return (
    <section className={s.section} aria-labelledby={id("register")}>
      <h2 id={id("register")} className="visually-hidden">
        Claims register
      </h2>
      <details className={s.register}>
        <summary>
          Claims register: {integer(detail.claims.length)} claim{detail.claims.length === 1 ? "" : "s"}, each cited to its file and page,
          sheet or paragraph
        </summary>
        <ul className={s.list}>
          {detail.claims.map((c) => (
            <li key={c.id}>
              <span>
                <span className={s.tag}>{c.id}</span> {c.claim}
              </span>
              {c.quote ? <blockquote className={s.quote}>{c.quote}</blockquote> : null}
              <Citations citations={[toCitation(c)]} link={linkCitations} />
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
