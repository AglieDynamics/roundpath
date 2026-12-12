import { Pill } from "@/components/ui/Layout";
import { duration } from "@/lib/format";
import type { PageTime } from "@/lib/raise/links-rules";
import s from "./decks.module.css";

/**
 * Time per page as horizontal bars from a shared baseline, value at the tip. The page that
 * held attention longest is drawn in the full accent and labelled, so it never relies on
 * colour alone. The list doubles as the table view: every value is in the text.
 */
export function PageTimeChart({ pages, caption }: { pages: PageTime[]; caption: string }) {
  const max = Math.max(1, ...pages.map((p) => p.ms));
  return (
    <figure className={s.chart}>
      <figcaption>{caption}</figcaption>
      <ol className={s.bars}>
        {pages.map((p) => (
          <li key={p.page} className={[s.bar, p.longest ? s.longest : ""].filter(Boolean).join(" ")}>
            <span>Page {p.page}</span>
            <span className={s.track} aria-hidden="true">
              <i style={{ width: `${(p.ms / max) * 100}%` }} data-empty={p.ms === 0} />
            </span>
            <span className={`${s.value} num`}>
              {duration(p.ms)}
              {p.longest ? <Pill tone="accent">Longest</Pill> : null}
            </span>
          </li>
        ))}
      </ol>
    </figure>
  );
}
