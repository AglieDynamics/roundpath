import Link from "next/link";
import { TaskList } from "@/components/raise/tasks/TaskList";
import { ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Layout";
import { EmptyState } from "@/components/ui/States";
import { dateTime, duration } from "@/lib/format";
import type { RecentDeckView } from "@/lib/raise/pipeline";
import type { TaskItem } from "@/lib/raise/tasks";
import s from "./pipeline.module.css";

/** Open tasks due within the week (overdue first), with a link to the full list. */
export function TasksDueSoon({ slug, tasks, today, canEdit }: { slug: string; tasks: TaskItem[]; today: string; canEdit: boolean }) {
  return (
    <Card>
      <div className={s.cardHead}>
        <h2>Tasks due this week</h2>
        <Link href={`/w/${slug}/raise/tasks`}>All tasks</Link>
      </div>
      <TaskList
        slug={slug}
        tasks={tasks}
        today={today}
        canEdit={canEdit}
        label="Tasks due this week"
        emptyTitle="Nothing due this week"
        emptyText="Follow-ups with a due date show up here and in your daily email."
        emptyActions={
          canEdit ? (
            <ButtonLink href={`/w/${slug}/raise/tasks`} variant="secondary">
              Add a task
            </ButtonLink>
          ) : undefined
        }
      />
    </Card>
  );
}

/** Deck views on tracked links in the last seven days, newest first. */
export function RecentDeckViews({ slug, views, total }: { slug: string; views: RecentDeckView[]; total: number }) {
  return (
    <Card>
      <div className={s.cardHead}>
        <h2>Deck views, last 7 days</h2>
        <Link href={`/w/${slug}/raise/decks`}>Decks and links</Link>
      </div>
      {views.length === 0 ? (
        <EmptyState
          title="No deck views this week"
          actions={
            <ButtonLink href={`/w/${slug}/raise/decks`} variant="secondary">
              Send a tracked link
            </ButtonLink>
          }
        >
          Tracked links show who opened your deck, when, and for how long.
        </EmptyState>
      ) : (
        <>
          <ul className={s.viewList}>
            {views.map((v) => (
              <li key={v.id}>
                <span>
                  {v.raiseInvestorId && v.investorName ? (
                    <Link href={`/w/${slug}/raise/investors/${v.raiseInvestorId}`}>{v.investorName}</Link>
                  ) : (
                    v.recipientLabel
                  )}
                  <small>{[v.viewerEmail, dateTime(v.startedAt)].filter(Boolean).join(" · ")}</small>
                </span>
                <span className="num">{duration(v.totalMs)}</span>
              </li>
            ))}
          </ul>
          {total > views.length ? (
            <p className={s.muted}>
              Showing the latest <span className="num">{views.length}</span> of <span className="num">{total}</span> views.
            </p>
          ) : null}
        </>
      )}
    </Card>
  );
}
