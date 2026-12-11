import Image from "next/image";
import Link from "next/link";
import s from "./landing.module.css";

const NAV = [
  { href: "#workspaces", label: "Workspaces" },
  { href: "#raise", label: "Raise CRM" },
  { href: "#evaluations", label: "Evaluations" },
  { href: "#portfolio", label: "Portfolio" },
  { href: "#pricing", label: "Pricing" },
  { href: "#roadmap", label: "Roadmap" },
];

export function SiteHeader() {
  return (
    <header className={s.header}>
      <div className={`wrap ${s.headerRow}`}>
        <Link href="/" className={s.logo} aria-label="RoundPath.tech home">
          <Image src="/brand/mark.png" alt="" width={30} height={30} priority />
          <span className={s.logoText}>
            RoundPath<span className={s.tech}>.tech</span>
          </span>
        </Link>
        <nav className={s.nav} aria-label="Sections">
          {NAV.map((item) => (
            <a key={item.href} href={item.href}>
              {item.label}
            </a>
          ))}
        </nav>
        <a href="#access" className={`${s.btn} ${s.headerCta}`}>
          Request early access
        </a>
      </div>
    </header>
  );
}
