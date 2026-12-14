import Image from "next/image";
import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/States";
import s from "./viewer.module.css";

/**
 * "Shared by {company} via RoundPath": the viewer's only branding. Without a company it says
 * `tagline`, which defaults to "Shared via RoundPath".
 */
export function ViewerBrand({ company, tagline = "Shared via RoundPath" }: { company: string | null; tagline?: string }) {
  return (
    <div className={s.brand}>
      <Image src="/brand/mark.png" alt="" width={24} height={24} />
      <p>
        {company ? (
          <>
            Shared by <b>{company}</b> via RoundPath
          </>
        ) : (
          tagline
        )}
      </p>
    </div>
  );
}

/** Page frame for the gates and notices: brand bar on top, one panel in the middle. */
export function ViewerFrame({ company, tagline, children }: { company: string | null; tagline?: string; children: ReactNode }) {
  return (
    <div className={s.frame}>
      <header className={s.bar}>
        <ViewerBrand company={company} tagline={tagline} />
      </header>
      <main className={s.center}>
        <section className={s.panel}>{children}</section>
      </main>
    </div>
  );
}

export function ViewerSkeleton() {
  return (
    <div className={s.shell} role="status" aria-label="Loading deck">
      <header className={s.bar}>
        <Skeleton height={24} width={240} />
      </header>
      <div className={s.center}>
        <Skeleton height={240} width="min(640px, 90vw)" />
      </div>
      <div className={s.controls}>
        <Skeleton height={48} width={200} />
      </div>
    </div>
  );
}

const UNAVAILABLE_TITLE = {
  expired: "This link has expired",
  revoked: "This link was turned off",
} as const;

/** A link that exists but can't be read any more. Says why, without revealing who shared it. */
export function LinkUnavailable({ state }: { state: keyof typeof UNAVAILABLE_TITLE }) {
  return (
    <ViewerFrame company={null}>
      <h1>{UNAVAILABLE_TITLE[state]}</h1>
      <p>Ask the person who shared it for a new link.</p>
    </ViewerFrame>
  );
}
