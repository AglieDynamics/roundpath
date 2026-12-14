import Image from "next/image";
import Link from "next/link";
import { LEGAL_PAGES } from "@/lib/legal";
import s from "./site.module.css";

export function SiteFooter() {
  return (
    <footer className={s.footer}>
      <div className="wrap">
        <div className={s.footRow}>
          <Link href="/" className={s.logo} aria-label="RoundPath.tech home">
            <Image src="/brand/mark.png" alt="" width={28} height={28} />
            <span>
              RoundPath<span className={s.tech}>.tech</span>
            </span>
          </Link>
          <nav className={s.footNav} aria-label="Footer">
            <Link href="/match">Match</Link>
            <Link href="/directory">Directory</Link>
            <Link href="/shortlist">Shortlist</Link>
            <Link href="/#pricing">Pricing</Link>
          </nav>
        </div>
        <div className={s.footNotes}>
          <p>
            Data from 15 source lists compiled between 2016 and December 2026: US, NYC, UK, European, French,
            Australian, Middle East, pre-seed and seed investor lists, two fund-raise trackers, a global accelerator
            list, a Spanish startup deals log and a worldwide directory of investment firms. Duplicates merged by
            website and name; contact emails and individual people are not shown here.
          </p>
          <p>
            Fund sizes: $ = USD, € = European tracker. Websites checked for format, not that they are live.
          </p>
          <p>
            RoundPath is a software provider. It does not arrange deals or advise on investments. © RoundPath.tech
          </p>
          <nav className={s.legalNav} aria-label="Legal">
            {LEGAL_PAGES.map((page) => (
              <Link key={page.href} href={page.href}>
                {page.label}
              </Link>
            ))}
          </nav>
        </div>
      </div>
    </footer>
  );
}
