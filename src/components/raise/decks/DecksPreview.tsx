import { Card, Pill } from "@/components/ui/Layout";
import ui from "@/components/ui/ui.module.css";
import { date, DASH, duration, integer } from "@/lib/format";
import type { BoardInvestor, DeckLinkSummary, DeckVersion } from "@/lib/raise/decks";
import { versionLabel } from "@/lib/raise/decks-rules";
import { RAISE_STAGE_LABEL } from "@/lib/taxonomy";
import s from "./decks.module.css";

/**
 * What tracked links would look like for this founder, from their own data: their decks and
 * links if they have any (kept from a trial), otherwise the investors on their raise board.
 */
export function DecksPreview({
  decks,
  links,
  investors,
}: {
  decks: DeckVersion[];
  links: DeckLinkSummary[];
  investors: BoardInvestor[];
}) {
  if (decks.length > 0) {
    return (
      <div className={ui.tableWrap}>
        <table className={ui.table}>
          <thead>
            <tr>
              <th scope="col">Deck</th>
              <th scope="col">Uploaded</th>
              <th scope="col" className="num">
                Links
              </th>
              <th scope="col" className="num">
                Opens
              </th>
              <th scope="col" className="num">
                Time spent
              </th>
            </tr>
          </thead>
          <tbody>
            {decks.map((deck) => {
              const deckLinks = links.filter((l) => l.deckId === deck.id);
              const opens = deckLinks.reduce((n, l) => n + l.stats.opens, 0);
              const totalMs = deckLinks.reduce((n, l) => n + l.stats.totalMs, 0);
              return (
                <tr key={deck.id}>
                  <td>
                    <Pill tone="accent">{versionLabel(deck.version)}</Pill> {deck.label}
                  </td>
                  <td>{date(deck.createdAt)}</td>
                  <td className="num">{integer(deckLinks.length)}</td>
                  <td className="num">{integer(opens)}</td>
                  <td className="num">{opens > 0 ? duration(totalMs) : DASH}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  if (investors.length > 0) {
    return (
      <div className={ui.tableWrap}>
        <table className={ui.table}>
          <caption className="visually-hidden">Investors on your pipeline you could send a tracked link to</caption>
          <thead>
            <tr>
              <th scope="col">Who you’d send tracked links to</th>
              <th scope="col">Pipeline stage</th>
              <th scope="col">Tracked link</th>
            </tr>
          </thead>
          <tbody>
            {investors.slice(0, 8).map((investor) => (
              <tr key={investor.id}>
                <td>
                  {investor.name}
                  {investor.contactName ? <span className={s.muted}> · {investor.contactName}</span> : null}
                </td>
                <td>{RAISE_STAGE_LABEL[investor.stage]}</td>
                <td className={s.muted}>Not sent</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <Card>
      <p>
        Upload your deck once, then send each investor their own link. You’ll see who opened it, when, and how long
        they spent on every page, with an email the first time each link is opened.
      </p>
    </Card>
  );
}
