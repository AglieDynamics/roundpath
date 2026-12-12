"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition, type ReactNode } from "react";
import { deleteTaskAction, setTaskDoneAction } from "@/app/(app)/w/[slug]/raise/tasks/actions";
import { Alert, EmptyState } from "@/components/ui/States";
import { date } from "@/lib/format";
import { dueStatus } from "@/lib/raise/due";
import type { TaskItem } from "@/lib/raise/tasks";
import s from "./tasks.module.css";

/**
 * Tasks with a checkbox to complete or reopen (shown at once, rolled back on failure),
 * due dates with overdue highlighted, the related investor and assignee, and delete.
 */
export function TaskList({
  slug,
  tasks,
  today,
  canEdit,
  showInvestor = true,
  emptyTitle,
  emptyText,
  emptyActions,
  label,
}: {
  slug: string;
  tasks: TaskItem[];
  today: string;
  canEdit: boolean;
  showInvestor?: boolean;
  emptyTitle: string;
  emptyText?: ReactNode;
  emptyActions?: ReactNode;
  /** Accessible name for the list. */
  label: string;
}) {
  const [items, toggleOptimistic] = useOptimistic(tasks, (current: TaskItem[], id: string) =>
    current.map((t) => (t.id === id ? { ...t, doneOn: t.doneOn ? null : today } : t)),
  );
  const [, startTransition] = useTransition();
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function toggle(task: TaskItem) {
    setError(null);
    startTransition(async () => {
      toggleOptimistic(task.id);
      const r = await setTaskDoneAction(slug, task.id, task.doneOn === null);
      if (!r.ok) setError(`“${task.title}” couldn’t be updated. ${r.error}`);
    });
  }

  async function remove(task: TaskItem) {
    setError(null);
    setDeletingId(task.id);
    const r = await deleteTaskAction(slug, task.id);
    setDeletingId(null);
    if (!r.ok) setError(`“${task.title}” couldn’t be deleted. ${r.error}`);
  }

  if (items.length === 0) {
    return (
      <EmptyState title={emptyTitle} actions={emptyActions}>
        {emptyText}
      </EmptyState>
    );
  }

  return (
    <div className={s.stack}>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <ul className={s.list} aria-label={label}>
        {items.map((task) => {
          const done = task.doneOn !== null;
          const due = done ? null : dueStatus(task.dueDate, today);
          return (
            <li key={task.id} className={[s.row, done ? s.done : ""].filter(Boolean).join(" ")}>
              <label className={s.check}>
                <input type="checkbox" checked={done} disabled={!canEdit} onChange={() => toggle(task)} />
                <span className={s.body}>
                  <span className={s.title}>{task.title}</span>
                  <span className={s.meta}>
                    {task.doneOn ? <span>Done {date(task.doneOn)}</span> : null}
                    {due ? (
                      <span className={due.tone === "overdue" ? s.overdue : due.tone === "today" ? s.today : undefined}>{due.label}</span>
                    ) : null}
                    {task.assigneeName ? <span>{task.assigneeName}</span> : null}
                  </span>
                </span>
              </label>
              {showInvestor && task.investor ? (
                <Link className={s.related} href={`/w/${slug}/raise/investors/${task.investor.id}`}>
                  {task.investor.name}
                </Link>
              ) : null}
              {canEdit ? (
                <button
                  type="button"
                  className={s.remove}
                  aria-label={`Delete task: ${task.title}`}
                  disabled={deletingId !== null}
                  onClick={() => remove(task)}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
                  </svg>
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
