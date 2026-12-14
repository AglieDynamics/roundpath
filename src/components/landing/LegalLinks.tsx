import Link from "next/link";
import { LEGAL_PAGES } from "@/lib/legal";
import s from "./landing.module.css";

/** Privacy, Terms and Imprint, for the landing page footer. */
export function LegalLinks() {
  return (
    <nav className={s.legalNav} aria-label="Legal">
      {LEGAL_PAGES.map((page) => (
        <Link key={page.href} href={page.href}>
          {page.label}
        </Link>
      ))}
    </nav>
  );
}
