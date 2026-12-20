"use client";

import { useRouter } from "next/navigation";
import { createContext, use, useTransition, type ReactNode } from "react";
import s from "./site.module.css";

type UrlTransition = {
  /** True while the server renders the page for a new URL. */
  pending: boolean;
  /** Replaces the URL (no history entry, no scroll) and re-renders the page for it. */
  replace: (href: string) => void;
};

const UrlTransitionContext = createContext<UrlTransition | null>(null);

/**
 * Shares one navigation transition between filter controls and the results they drive, so
 * results dim while new ones stream in instead of flashing a skeleton on every change.
 */
export function UrlTransitionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const replace = (href: string) => startTransition(() => router.replace(href, { scroll: false }));
  return <UrlTransitionContext value={{ pending, replace }}>{children}</UrlTransitionContext>;
}

export function useUrlTransition(): UrlTransition {
  const value = use(UrlTransitionContext);
  if (!value) throw new Error("useUrlTransition must be used inside UrlTransitionProvider");
  return value;
}

/** Wraps results; marks them busy and dims them while new ones load. */
export function PendingRegion({ children, label }: { children: ReactNode; label: string }) {
  const { pending } = useUrlTransition();
  return (
    <section className={s.pendingRegion} aria-busy={pending} aria-label={label}>
      {children}
    </section>
  );
}
