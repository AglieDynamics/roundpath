import type { Metadata } from "next";
import { Suspense } from "react";
import app from "@/components/app/app.module.css";
import { ReviewTopbar } from "@/components/review/ReviewTopbar";
import { Skeleton } from "@/components/ui/States";

export const metadata: Metadata = { title: "Review", robots: { index: false, follow: false } };

/**
 * RoundPath's reviewer console, outside the workspace app. The top bar and every page check
 * that the signed-in user is an active reviewer; anyone else gets a plain not-found.
 */
export default function ReviewLayout({ children }: LayoutProps<"/review">) {
  return (
    <>
      <header className={app.topbar}>
        <Suspense
          fallback={
            <>
              <div className={`wrap ${app.topRow}`}>
                <Skeleton height={28} width={260} />
              </div>
              <div className={`wrap ${app.navRow}`}>
                <Skeleton height={40} width={280} />
              </div>
            </>
          }
        >
          <ReviewTopbar />
        </Suspense>
      </header>
      <main className={`wrap ${app.main}`}>{children}</main>
    </>
  );
}
