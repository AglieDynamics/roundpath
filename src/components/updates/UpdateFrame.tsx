import Image from "next/image";
import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/States";
import s from "./updates.module.css";

/** "Requested by {investor} via RoundPath" on top, one panel in the middle. */
export function UpdateFrame({ investor, children }: { investor: string | null; children: ReactNode }) {
  return (
    <div className={s.frame}>
      <header className={s.bar}>
        <Image src="/brand/mark.png" alt="" width={24} height={24} />
        <p>
          {investor ? (
            <>
              Requested by <b>{investor}</b> via RoundPath
            </>
          ) : (
            "Monthly updates via RoundPath"
          )}
        </p>
      </header>
      <main className={s.main}>
        <section className={s.panel}>{children}</section>
      </main>
    </div>
  );
}

export function UpdateSkeleton() {
  return (
    <UpdateFrame investor={null}>
      <div className={s.form} role="status" aria-label="Loading the update form">
        <Skeleton height={30} width="70%" />
        <Skeleton height={16} width="90%" />
        <Skeleton height={240} />
      </div>
    </UpdateFrame>
  );
}
