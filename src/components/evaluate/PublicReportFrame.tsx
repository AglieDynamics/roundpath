import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/States";
import { ViewerBrand, ViewerFrame } from "@/components/viewer/ViewerFrame";
import s from "./evaluate.module.css";

/** Page frame for shared reports and their verification pages: no app chrome, one brand line. */
export function PublicReportFrame({ company, children }: { company: string | null; children: ReactNode }) {
  return (
    <div className={s.publicFrame}>
      <header className={s.publicBar}>
        <ViewerBrand company={company} />
      </header>
      <main className={s.publicReport}>{children}</main>
    </div>
  );
}

export function PublicReportSkeleton({ label }: { label: string }) {
  return (
    <div className={s.publicFrame} role="status" aria-label={label}>
      <header className={s.publicBar}>
        <Skeleton height={24} width={240} />
      </header>
      <div className={s.publicReport}>
        <Skeleton height={32} width={280} />
        <Skeleton height={120} />
        <Skeleton height={240} />
      </div>
    </div>
  );
}

/**
 * Generic answer for unknown, malformed and turned-off links: says nothing about whether a report
 * exists. Centred like the other link notices (rooms, decks).
 */
export function PublicReportNotFound() {
  return (
    <ViewerFrame company={null}>
      <h1>This link doesn’t work</h1>
      <p>Check that you copied the whole link, or ask the person who shared it for a new one.</p>
    </ViewerFrame>
  );
}
