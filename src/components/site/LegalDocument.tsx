import Link from "next/link";
import type { ReactNode } from "react";
import { date } from "@/lib/format";
import { LEGAL_LAST_UPDATED, LEGAL_PAGES } from "@/lib/legal";
import { PageBand } from "./PageBand";
import s from "./legal.module.css";
import site from "./site.module.css";

export type LegalSection = { id: string; title: string; body: ReactNode };

type LegalHref = (typeof LEGAL_PAGES)[number]["href"];

/** Documents with this many sections or more get a table of contents. */
const TOC_MIN_SECTIONS = 6;

/**
 * A legal page: the title band, numbered sections and, for longer documents, a table of
 * contents that stays beside the text on wide screens. Section numbers let one document
 * point to a part of another ("Terms, section 7").
 */
export function LegalDocument({
  title,
  intro,
  current,
  sections,
}: {
  title: string;
  intro: ReactNode;
  current: LegalHref;
  sections: readonly LegalSection[];
}) {
  return (
    <>
      <PageBand kicker="Legal" title={title}>
        {intro} Last updated <time dateTime={LEGAL_LAST_UPDATED}>{date(LEGAL_LAST_UPDATED)}</time>.
      </PageBand>
      <div className={`wrap ${site.main} ${s.layout}`}>
        <aside className={s.aside}>
          {sections.length >= TOC_MIN_SECTIONS ? (
            <nav className={s.toc} aria-labelledby="toc-title">
              <h2 id="toc-title">On this page</h2>
              <ol>
                {sections.map((section, i) => (
                  <li key={section.id}>
                    <a href={`#${section.id}`}>
                      <span className={s.no}>{i + 1}</span>
                      {section.title}
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          ) : null}
          <nav className={s.docs} aria-label="Legal documents">
            {LEGAL_PAGES.map((page) => (
              <Link key={page.href} href={page.href} aria-current={page.href === current ? "page" : undefined}>
                {page.label}
              </Link>
            ))}
          </nav>
        </aside>
        <article className={s.article}>
          {sections.map((section, i) => (
            <section key={section.id} id={section.id} className={s.section} aria-labelledby={`${section.id}-title`}>
              <h2 id={`${section.id}-title`}>
                <span className={s.no}>{i + 1}</span>
                {section.title}
              </h2>
              {section.body}
            </section>
          ))}
        </article>
      </div>
    </>
  );
}

/** Label and value pairs, such as the company's details. */
export function Facts({ items }: { items: readonly { label: string; value: ReactNode }[] }) {
  return (
    <dl className={s.facts}>
      {items.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Rows of a named thing, what it is for and one detail, such as providers, cookies or retention periods. */
export function Entries({ items }: { items: readonly { name: string; text: ReactNode; detail?: ReactNode }[] }) {
  return (
    <ul className={s.entries}>
      {items.map((item) => (
        <li key={item.name}>
          <b>{item.name}</b>
          <span>{item.text}</span>
          {item.detail ? <span className={s.detail}>{item.detail}</span> : null}
        </li>
      ))}
    </ul>
  );
}

/** A short plain-language summary at the top of a document. */
export function Summary({ children }: { children: ReactNode }) {
  return <div className={s.summary}>{children}</div>;
}

/** The legal basis for one use of personal data, under the GDPR. */
export function Basis({ children }: { children: ReactNode }) {
  return (
    <p className={s.basis}>
      <b>Legal basis:</b> {children}
    </p>
  );
}
