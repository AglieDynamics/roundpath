"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { scrollToTop } from "./scroll";
import s from "./landing.module.css";

/** Section anchors on this page. */
const SECTIONS = [
  { href: "#raise", label: "Raise CRM" },
  { href: "#evaluations", label: "Evaluations" },
  { href: "#portfolio", label: "Portfolio" },
  { href: "#pricing", label: "Pricing" },
];

/** The free investor tools, on their own pages. */
const TOOLS = [
  { href: "/match", label: "Match" },
  { href: "/directory", label: "Directory" },
];

export function SiteHeader() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  // Close on Escape (returning focus to the toggle), on a click outside, and when the
  // window grows past the mobile breakpoint.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        toggleRef.current?.focus();
      }
    };
    const onPointer = (e: PointerEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) setOpen(false);
    };
    const desktop = window.matchMedia("(min-width: 901px)");
    const onResize = () => desktop.matches && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    desktop.addEventListener("change", onResize);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
      desktop.removeEventListener("change", onResize);
    };
  }, [open]);

  // On the home page the logo scrolls back to the top instead of reloading the page.
  const onLogoClick = (e: MouseEvent<HTMLAnchorElement>) => {
    setOpen(false);
    if (pathname !== "/") return;
    e.preventDefault();
    scrollToTop();
  };

  return (
    <header ref={headerRef} className={s.header} data-open={open ? "" : undefined}>
      <div className={`wrap ${s.headerRow}`}>
        <Link href="/" className={s.logo} aria-label="RoundPath.tech home" onClick={onLogoClick}>
          <Image src="/brand/mark.png" alt="" width={30} height={30} priority />
          <span className={s.logoText}>
            RoundPath<span className={s.tech}>.tech</span>
          </span>
        </Link>
        <nav id="site-menu" className={s.nav} aria-label="Sections">
          {TOOLS.map((item) => (
            <Link key={item.href} href={item.href}>
              {item.label}
            </Link>
          ))}
          {SECTIONS.map((item) => (
            <a key={item.href} href={item.href} onClick={() => setOpen(false)}>
              {item.label}
            </a>
          ))}
          <Link href="/sign-in" className={s.navSignIn}>
            Sign in
          </Link>
        </nav>
        <Link href="/sign-in" className={s.signIn}>
          Sign in
        </Link>
        <Link href="/sign-up?next=%2Fapp" className={`${s.btn} ${s.headerCta}`} onClick={() => setOpen(false)}>
          Create a free account
        </Link>
        <button
          ref={toggleRef}
          type="button"
          className={s.menuToggle}
          aria-expanded={open}
          aria-controls="site-menu"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((v) => !v)}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <path className={s.bar1} d="M4 7h16" />
            <path className={s.bar2} d="M4 12h16" />
            <path className={s.bar3} d="M4 17h16" />
          </svg>
        </button>
      </div>
    </header>
  );
}
