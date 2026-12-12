import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { UpdateForm } from "@/components/updates/UpdateForm";
import { UpdateFrame, UpdateSkeleton } from "@/components/updates/UpdateFrame";
import s from "@/components/updates/updates.module.css";
import { isoDate } from "@/lib/format";
import { findPostedUpdate, findUpdateTarget, lastReportedCurrency, readSubmitterClaims } from "@/lib/portfolio/updates";
import { expectedPeriod, periodChoices, withinEditWindow } from "@/lib/portfolio/updates-rules";

export const metadata: Metadata = {
  title: "Monthly update",
  robots: { index: false, follow: false },
  // The slug is the capability: never send it to other sites.
  referrer: "no-referrer",
};

async function MonthlyUpdate({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: PageProps<"/u/[slug]">["searchParams"];
}) {
  const [{ slug }, raw] = await Promise.all([params, searchParams]);
  const target = await findUpdateTarget(slug);
  if (!target) notFound();

  if (!target.updatesEnabled || !target.workspaceAccepts) {
    return (
      <UpdateFrame investor={target.workspaceName}>
        <div className={s.intro}>
          <h1>This link isn’t taking updates</h1>
          <p>
            {target.workspaceName} has paused updates through this link. Ask them for a new one if you meant to send an update.
          </p>
        </div>
      </UpdateFrame>
    );
  }

  // Reads the request's cookie before the clock, so nothing time-based is prerendered.
  const claims = await readSubmitterClaims(target.companyId);
  const now = new Date();
  const today = isoDate(now);
  const periods = periodChoices(today);
  const period = typeof raw.period === "string" && periods.includes(raw.period) ? raw.period : expectedPeriod(today);
  const [posted, lastCurrency] = await Promise.all([
    findPostedUpdate(target.companyId, period),
    lastReportedCurrency(target.companyId),
  ]);
  const editable = posted != null && (claims?.ids.includes(posted.id) ?? false) && withinEditWindow(posted.submittedAt, now);

  return (
    <UpdateFrame investor={target.workspaceName}>
      <div className={s.intro}>
        <h1>{target.companyName}: monthly update</h1>
        <p>
          {target.workspaceName} asks for a short update each month. It takes about five minutes and needs no account. Leave out
          anything you don’t track.
        </p>
      </div>
      <UpdateForm
        key={period}
        slug={slug}
        investor={target.workspaceName}
        period={period}
        periods={periods}
        defaultCurrency={lastCurrency ?? "EUR"}
        existing={
          editable
            ? {
                currency: posted.currency,
                mrr: posted.mrr,
                burn: posted.burn,
                cash: posted.cash,
                runwayMonths: posted.runwayMonths,
                headcount: posted.headcount,
                highlights: posted.highlights,
                asks: posted.asks,
                submittedByEmail: posted.submittedByEmail,
              }
            : null
        }
        locked={posted && !editable ? posted.submittedAt : null}
      />
    </UpdateFrame>
  );
}

export default function MonthlyUpdatePage({ params, searchParams }: PageProps<"/u/[slug]">) {
  return (
    <Suspense fallback={<UpdateSkeleton />}>
      <MonthlyUpdate params={params} searchParams={searchParams} />
    </Suspense>
  );
}
