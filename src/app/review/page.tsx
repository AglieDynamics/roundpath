import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { QueueTable } from "@/components/review/QueueTable";
import { ReleasedTable } from "@/components/review/ReleasedTable";
import r from "@/components/review/review.module.css";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader, Stack } from "@/components/ui/Layout";
import { EmptyState, PageSkeleton } from "@/components/ui/States";
import { requireStaff } from "@/lib/review/access";
import { compareByPromise, isQueueFilter, matchesFilter, QUEUE_FILTERS, RELEASED_TAB_DAYS, type QueueFilter } from "@/lib/review/console";
import { listQueue, listReleased } from "@/lib/review/orders";

export const metadata: Metadata = { title: "Review queue" };

const DAY_MS = 86_400_000;

function queueHref(view: "open" | "released", filter: QueueFilter = "all"): string {
  if (view === "released") return "/review?view=released";
  return filter === "all" ? "/review" : `/review?filter=${filter}`;
}

const EMPTY_FILTER: Record<Exclude<QueueFilter, "all">, { title: string; body: string }> = {
  mine: { title: "Nothing assigned to you", body: "Orders show here once a lead gives you one of their gates." },
  unassigned: { title: "Every open gate has a reviewer", body: "Orders whose open gate has nobody on it show here for a lead to assign." },
};

async function Queue({ searchParams }: Pick<PageProps<"/review">, "searchParams">) {
  const staff = await requireStaff("/review");
  const query = await searchParams;
  const view = query.view === "released" ? "released" : "open";
  const filter: QueueFilter = isQueueFilter(query.filter) ? query.filter : "all";
  const now = new Date();
  const [queue, released] = await Promise.all([listQueue(staff), listReleased(staff, new Date(now.getTime() - RELEASED_TAB_DAYS * DAY_MS))]);
  const sorted = [...queue].sort(compareByPromise(now));
  const shown = sorted.filter((order) => matchesFilter(order, filter, staff.user.id));

  return (
    <Stack>
      <PageHeader
        title="Review queue"
        description="Premium evaluations with the review team, earliest promise first. An order turns amber 24 hours before its promise and red once it’s late."
      />
      <nav className={r.tabs} aria-label="Queue views">
        <Link href={queueHref("open")} aria-current={view === "open" ? "page" : undefined}>
          In review <span className={r.count}>{queue.length}</span>
        </Link>
        <Link href={queueHref("released")} aria-current={view === "released" ? "page" : undefined}>
          Released <span className={r.count}>{released.length}</span>
        </Link>
      </nav>

      {view === "released" ? (
        released.length === 0 ? (
          <EmptyState title="Nothing released lately" actions={<ButtonLink href={queueHref("open")} variant="secondary">See orders in review</ButtonLink>}>
            Reports released in the last {RELEASED_TAB_DAYS} days show here once G6 is signed.
          </EmptyState>
        ) : (
          <>
            <p className={r.legend}>Released in the last {RELEASED_TAB_DAYS} days, newest first.</p>
            <ReleasedTable orders={released} />
          </>
        )
      ) : (
        <>
          <nav className={r.filters} aria-label="Filter orders">
            {QUEUE_FILTERS.map((f) => (
              <Link key={f.value} href={queueHref("open", f.value)} aria-current={filter === f.value ? "page" : undefined}>
                {f.label}
                <span className={r.count}>{sorted.filter((order) => matchesFilter(order, f.value, staff.user.id)).length}</span>
              </Link>
            ))}
          </nav>
          {queue.length === 0 ? (
            <EmptyState
              title="No Premium orders in review"
              actions={
                <ButtonLink href={queueHref("released")} variant="secondary">
                  See released reports
                </ButtonLink>
              }
            >
              When the AI draft of a Premium order is ready it lands here, and a lead assigns G1 to start the review.
            </EmptyState>
          ) : filter !== "all" && shown.length === 0 ? (
            <EmptyState
              title={EMPTY_FILTER[filter].title}
              actions={
                <ButtonLink href={queueHref("open")} variant="secondary">
                  See all orders
                </ButtonLink>
              }
            >
              {EMPTY_FILTER[filter].body}
            </EmptyState>
          ) : (
            <QueueTable orders={shown} now={now} />
          )}
        </>
      )}
    </Stack>
  );
}

export default function QueuePage({ searchParams }: PageProps<"/review">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={4} />}>
      <Queue searchParams={searchParams} />
    </Suspense>
  );
}
