import s from "./landing.module.css";

/**
 * Illustration of the Raise CRM board and a tracked deck link's view log. Investor names
 * are descriptions, not real funds; the page marks it as sample data.
 */
const COLUMNS = [
  {
    title: "Target",
    count: 14,
    cards: [
      { name: "Seed fund · Berlin", meta: "Cheque €250K–1M", score: 91 },
      { name: "Angel network · Paris", meta: "Warm intro via advisor", score: 84 },
    ],
  },
  {
    title: "Deck sent",
    count: 9,
    cards: [
      { name: "Climate VC · Amsterdam", meta: "Opened twice", score: 88, due: "Follow up Fri" },
      { name: "Operator angels · London", meta: "Viewed 4m 12s", score: 79 },
    ],
  },
  {
    title: "Meeting",
    count: 4,
    cards: [{ name: "B2B software fund · Munich", meta: "Partner call booked", score: 86, due: "Send model Tue" }],
  },
  {
    title: "Term sheet",
    count: 1,
    cards: [{ name: "Seed lead · Stockholm", meta: "Committed €900K", score: 93 }],
  },
];

/** Seconds spent per page of a 12-page deck. */
const PAGE_SECONDS = [24, 18, 31, 22, 40, 36, 96, 58, 20, 14, 26, 12];
const HOT_PAGE = PAGE_SECONDS.indexOf(Math.max(...PAGE_SECONDS));

export function HeroPreview() {
  const max = Math.max(...PAGE_SECONDS);
  return (
    <figure className={s.preview} aria-label="Preview of the Raise CRM pipeline and a tracked deck link">
      <div className={s.window}>
        <div className={s.chrome} aria-hidden="true">
          <i />
          <i />
          <i />
          <span>Raise CRM · Investor pipeline</span>
        </div>
        <div className={s.winBody}>
          <div className={s.roundBar}>
            <b className="num">€900K committed</b>
            <span>of €1.5M seed round · 28 investors · close 31 Mar 2027</span>
          </div>
          <div className={s.progress} role="img" aria-label="60% of the round committed">
            <i style={{ width: "60%" }} />
          </div>
          <div className={s.board}>
            {COLUMNS.map((col) => (
              <div key={col.title} className={s.col}>
                <div className={s.colHead}>
                  {col.title}
                  <span className="num">{col.count}</span>
                </div>
                {col.cards.map((card) => (
                  <div key={card.name} className={s.card}>
                    <b>{card.name}</b>
                    <em>{card.meta}</em>
                    <span className={s.score}>Match {card.score}</span>
                    {card.due ? <span className={s.due}>{card.due}</span> : null}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className={s.floatGate}>
        <i aria-hidden="true">✓</i>
        Premium review · G4 Valuation signed
      </div>

      <div className={s.floatLink}>
        <b>Tracked link · Climate VC, Amsterdam</b>
        <span className={s.meta}>Opened 3 times · 6m 37s in total · deck v4</span>
        <div className={s.pages} role="img" aria-label={`Time per page; longest on page ${HOT_PAGE + 1}, unit economics`}>
          {PAGE_SECONDS.map((sec, i) => (
            <i key={i} style={{ height: `${Math.max(12, (sec / max) * 100)}%` }} data-hot={i === HOT_PAGE ? "" : undefined} />
          ))}
        </div>
        <span className={s.meta}>Longest on page {HOT_PAGE + 1}: unit economics</span>
      </div>

      <figcaption className={s.sampleNote}>Sample data for illustration.</figcaption>
    </figure>
  );
}
