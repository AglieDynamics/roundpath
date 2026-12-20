import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { QualityList } from "@/components/review/QualityList";
import r from "@/components/review/review.module.css";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader, Stack } from "@/components/ui/Layout";
import { EmptyState, PageSkeleton } from "@/components/ui/States";
import { canSeeQuality, requireStaff } from "@/lib/review/access";
import { listSamples } from "@/lib/review/quality";
import { activeReviewers } from "@/lib/review/roster";
import { isDisagreement, SAMPLE_EVERY } from "@/lib/review/rules";

export const metadata: Metadata = { title: "Quality sampling" };

async function Quality() {
  const staff = await requireStaff("/review/quality");
  if (!canSeeQuality(staff)) notFound();
  const [samples, reviewers] = await Promise.all([listSamples(staff), staff.isLead ? activeReviewers() : []]);
  const partners = reviewers.filter((p) => p.role === "partner");
  const toDiscuss = samples.filter((s) => s.gradeDifference !== null && isDisagreement(s.gradeDifference) && !s.discussedAt);
  const others = samples.filter((s) => !toDiscuss.includes(s));

  return (
    <Stack>
      <PageHeader
        title="Quality sampling"
        description={`One in ${SAMPLE_EVERY} released Premium reports is re-read by a second partner. Reads more than one grade apart are discussed at the weekly review.`}
      />
      {samples.length === 0 ? (
        <EmptyState
          title="No sampled reports yet"
          actions={
            <ButtonLink href="/review?view=released" variant="secondary">
              See released reports
            </ButtonLink>
          }
        >
          Every {SAMPLE_EVERY}th release is sampled automatically when G6 is signed, and shows here for a second read.
        </EmptyState>
      ) : (
        <>
          {toDiscuss.length > 0 ? (
            <section className={r.block} aria-labelledby="discuss-title">
              <h2 id="discuss-title">To discuss this week</h2>
              <QualityList samples={toDiscuss} staff={staff} partners={partners} />
            </section>
          ) : null}
          {others.length > 0 ? (
            <section className={r.block} aria-labelledby="samples-title">
              <h2 id="samples-title">{toDiscuss.length > 0 ? "Other samples" : "Samples"}</h2>
              <QualityList samples={others} staff={staff} partners={partners} />
            </section>
          ) : null}
        </>
      )}
    </Stack>
  );
}

export default function QualityPage() {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <Quality />
    </Suspense>
  );
}
