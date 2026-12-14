import Image from "next/image";
import type { ReactNode } from "react";
import { Stack } from "@/components/ui/Layout";
import { Skeleton } from "@/components/ui/States";
import s from "./lp.module.css";

/** "Shared by {manager} via RoundPath" on top, one panel in the middle: the frame for public co-invest links. */
export function PublicFrame({ manager, children }: { manager: string | null; children: ReactNode }) {
  return (
    <div className={s.frame}>
      <header className={s.bar}>
        <Image src="/brand/mark.png" alt="" width={24} height={24} />
        <p>
          {manager ? (
            <>
              Shared by <b>{manager}</b> via RoundPath
            </>
          ) : (
            "Co-invest offers via RoundPath"
          )}
        </p>
      </header>
      <main className={s.main}>
        <section className={s.panel}>{children}</section>
      </main>
    </div>
  );
}

export function PublicFrameSkeleton() {
  return (
    <PublicFrame manager={null}>
      <div role="status" aria-label="Loading">
        <Stack>
          <Skeleton height={30} width="70%" />
          <Skeleton height={16} width="90%" />
          <Skeleton height={220} />
        </Stack>
      </div>
    </PublicFrame>
  );
}
