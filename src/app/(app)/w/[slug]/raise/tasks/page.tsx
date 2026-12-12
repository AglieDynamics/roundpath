import { notFound } from "next/navigation";
import { Suspense } from "react";
import { RaiseWall } from "@/components/raise/pipeline/RaiseWall";
import { AddTaskForm } from "@/components/raise/tasks/AddTaskForm";
import { TaskList } from "@/components/raise/tasks/TaskList";
import s from "@/components/raise/tasks/tasks.module.css";
import ui from "@/components/ui/ui.module.css";
import { Card, PageHeader, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner } from "@/components/ui/SoftWall";
import { PageSkeleton } from "@/components/ui/States";
import { canView } from "@/lib/entitlements";
import { integer, isoDate } from "@/lib/format";
import { currentRound } from "@/lib/raise/add-investors";
import { canEditRaise } from "@/lib/raise/pipeline";
import { listInvestorOptions, listMembers, listTasks } from "@/lib/raise/tasks";
import { requireWorkspace } from "@/lib/session";

const TITLE = "Tasks";
const DESCRIPTION = "Follow-ups across your raise. Each morning, members get an email with what is due.";
const DONE_SHOWN = 50;

async function TasksPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "founder") notFound();
  if (!canView(ctx.access, "raise_crm")) {
    return (
      <>
        <PageHeader title={TITLE} description={DESCRIPTION} />
        <RaiseWall
          ctx={ctx}
          title="Never drop a follow-up"
          description="Tasks with due dates for every investor, overdue highlights and a daily email digest of what is due."
        />
      </>
    );
  }

  const workspaceId = ctx.workspace.id;
  const canEdit = canEditRaise(ctx);
  const round = await currentRound(workspaceId);
  const [open, done, members, investors] = await Promise.all([
    listTasks(workspaceId, { status: "open" }),
    listTasks(workspaceId, { status: "done", limit: DONE_SHOWN }),
    listMembers(workspaceId),
    round ? listInvestorOptions(workspaceId, round.id) : [],
  ]);
  const today = isoDate(new Date());

  return (
    <>
      <PageHeader
        title={TITLE}
        description={DESCRIPTION}
        actions={
          <a className={`${ui.btn} ${ui.secondary}`} href={`/w/${slug}/raise/export/tasks.csv`} download>
            Export CSV
          </a>
        }
      />
      <Stack>
        <ReadOnlyBanner ctx={ctx} feature="raise_crm" />
        {canEdit ? (
          <Card title="Add a task">
            <AddTaskForm slug={slug} members={members} investors={investors} />
          </Card>
        ) : null}
        <section aria-labelledby="open-tasks">
          <Stack tight>
            <h2 id="open-tasks" className={s.heading}>
              Open <span className="num">({integer(open.length)})</span>
            </h2>
            <TaskList
              slug={slug}
              tasks={open}
              today={today}
              canEdit={canEdit}
              label="Open tasks"
              emptyTitle="No open tasks"
              emptyText={canEdit ? "Add a follow-up above. Tasks due today or overdue are emailed each morning." : undefined}
            />
          </Stack>
        </section>
        <section aria-labelledby="done-tasks">
          <Stack tight>
            <h2 id="done-tasks" className={s.heading}>Done</h2>
            <TaskList
              slug={slug}
              tasks={done}
              today={today}
              canEdit={canEdit}
              label="Done tasks"
              emptyTitle="Nothing done yet"
              emptyText={`Completed tasks appear here, the latest ${DONE_SHOWN} first.`}
            />
          </Stack>
        </section>
      </Stack>
    </>
  );
}

export default function TasksRoute({ params }: PageProps<"/w/[slug]/raise/tasks">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <TasksPage params={params} />
    </Suspense>
  );
}
