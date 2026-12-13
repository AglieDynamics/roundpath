"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import s from "./site.module.css";

const NAV = [
  { href: "/match", label: "Match" },
  { href: "/directory", label: "Directory" },
  { href: "/shortlist", label: "Shortlist" },
  { href: "/evaluate", label: "Evaluate" },
  { href: "/#pricing", label: "Pricing" },
] as const;

/**
 * The tool links, marking the current page. Reading the path is request data on dynamic
 * routes, so this renders inside Suspense; the fallback is the same links, unmarked.
 */
function NavLinks({ onNavigate }: { onNavigate: () => void }) {
  const pathname = usePathname();
  return <Links pathname={pathname} onNavigate={onNavigate} />;
}

function Links({ pathname, onNavigate }: { pathname: string | null; onNavigate: () => void }) {
  return NAV.map((item) => {
    const active = pathname !== null && (pathname === item.href || pathname.startsWith(`${item.href}/`));
    return (
      <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} onClick={onNavigate}>
        {item.label}
      </Link>
    );
  });
}

/** Matches the CSS breakpoint where the links leave the menu panel. */
const DESKTOP_QUERY = "(min-width: 901px)";

/**
 * Header for the investor tools. At 900px and below the links move into a panel opened by
 * the menu button. `account` is the sign-in or workspace link, rendered on the server.
 */
export function SiteHeaderBar({ account }: { account: ReactNode }) {
  const [open, setOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  // Close on Escape (returning focus to the button), on a tap outside the header, and when
  // the window grows past the mobile breakpoint.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      toggleRef.current?.focus();
    };
    const onPointer = (e: PointerEvent) => {
      if (headerRef.current && e.target instanceof Node && !headerRef.current.contains(e.target)) setOpen(false);
    };
    const desktop = window.matchMedia(DESKTOP_QUERY);
    const onBreakpoint = () => {
      if (desktop.matches) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    desktop.addEventListener("change", onBreakpoint);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
      desktop.removeEventListener("change", onBreakpoint);
    };
  }, [open]);

  const close = () => setOpen(false);

  return (
    <header ref={headerRef} className={s.header} data-open={open ? "" : undefined}>
      <div className={`wrap ${s.headerRow}`}>
        <Link href="/" className={s.logo} aria-label="RoundPath.tech home" onClick={close}>
          <Image src="/brand/mark.png" alt="" width={30} height={30} priority />
          <span className={s.logoText}>
            RoundPath<span className={s.tech}>.tech</span>
          </span>
        </Link>
        <nav id="site-menu" className={s.nav} aria-label="Investor tools">
          <Suspense fallback={<Links pathname={null} onNavigate={close} />}>
            <NavLinks onNavigate={close} />
          </Suspense>
        </nav>
        <div className={s.account}>{account}</div>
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
