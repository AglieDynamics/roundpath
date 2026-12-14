"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import s from "./ui.module.css";

type Overflow = { start: boolean; end: boolean };

function Chevron({ side }: { side: "start" | "end" }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={side === "start" ? "m15 6-6 6 6 6" : "m9 6 6 6-6 6"} />
    </svg>
  );
}

/**
 * A row of links that scrolls sideways when it doesn't fit: tabs and section navigation.
 * The side with more items fades out and shows a chevron that scrolls it (keyboard users
 * reach every link with Tab, which scrolls it into view), and the current link
 * (`aria-current`) is centred whenever `activeKey` changes.
 */
export function ScrollStrip({
  label,
  activeKey,
  className,
  listClassName,
  children,
}: {
  label: string;
  /** Identifies the current link; the strip re-centres on it when this changes. */
  activeKey: string | null;
  className?: string;
  listClassName?: string;
  children: ReactNode;
}) {
  const list = useRef<HTMLElement>(null);
  /** Set once the person scrolls the strip themselves; until then it keeps the current link centred. */
  const moved = useRef(false);
  const [overflow, setOverflow] = useState<Overflow>({ start: false, end: false });

  const measure = useCallback(() => {
    const el = list.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    setOverflow({ start: el.scrollLeft > 1, end: el.scrollLeft < max - 1 });
  }, []);

  const centre = useCallback(() => {
    const el = list.current;
    const current = el?.querySelector<HTMLElement>("[aria-current]");
    if (el && current) el.scrollLeft = current.offsetLeft - (el.clientWidth - current.offsetWidth) / 2;
  }, []);

  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const markMoved = () => {
      moved.current = true;
    };
    // Sizes settle after fonts and styles load: re-centre on each change until the person scrolls.
    const observer = new ResizeObserver(() => {
      if (!moved.current) centre();
      measure();
    });
    observer.observe(el);
    for (const child of Array.from(el.children)) observer.observe(child);
    el.addEventListener("scroll", measure, { passive: true });
    el.addEventListener("pointerdown", markMoved);
    el.addEventListener("wheel", markMoved, { passive: true });
    el.addEventListener("touchstart", markMoved, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", measure);
      el.removeEventListener("pointerdown", markMoved);
      el.removeEventListener("wheel", markMoved);
      el.removeEventListener("touchstart", markMoved);
    };
  }, [centre, measure]);

  useEffect(() => {
    moved.current = false;
    centre();
    measure();
  }, [activeKey, centre, measure]);

  const scrollBy = (direction: -1 | 1) => {
    const el = list.current;
    if (!el) return;
    moved.current = true;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: direction * el.clientWidth * 0.7, behavior: reduce ? "auto" : "smooth" });
  };

  return (
    <div
      className={[s.strip, className].filter(Boolean).join(" ")}
      data-more-start={overflow.start ? "true" : undefined}
      data-more-end={overflow.end ? "true" : undefined}
    >
      <nav ref={list} className={[s.stripList, listClassName].filter(Boolean).join(" ")} aria-label={label}>
        {children}
      </nav>
      {/* Pointer shortcuts only: Tab already moves through every link and scrolls it into view. */}
      {overflow.start ? (
        <button type="button" className={s.stripMore} data-side="start" tabIndex={-1} aria-hidden="true" onClick={() => scrollBy(-1)}>
          <Chevron side="start" />
        </button>
      ) : null}
      {overflow.end ? (
        <button type="button" className={s.stripMore} data-side="end" tabIndex={-1} aria-hidden="true" onClick={() => scrollBy(1)}>
          <Chevron side="end" />
        </button>
      ) : null}
    </div>
  );
}
