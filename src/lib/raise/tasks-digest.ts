/**
 * The daily task digest: who hears about which tasks, and the email text. Pure, so the
 * recipient rules and copy are unit-tested; the job that sends it lives in tasks-jobs.ts.
 */
import { date } from "@/lib/format";

export type DigestMember = { userId: string; email: string; role: "owner" | "member" | "viewer" };

export type DigestTask = {
  title: string;
  /** YYYY-MM-DD, today or earlier. */
  dueDate: string;
  assigneeId: string | null;
  investorName: string | null;
};

/** A member's own tasks, plus unassigned ones for members who can act on them (not viewers). */
export function tasksForMember<T extends DigestTask>(member: DigestMember, tasks: readonly T[]): T[] {
  return tasks.filter((t) => t.assigneeId === member.userId || (t.assigneeId === null && member.role !== "viewer"));
}

function line(task: DigestTask, today: string): string {
  const about = task.investorName ? ` (${task.investorName})` : "";
  const when = task.dueDate === today ? "due today" : `overdue since ${date(task.dueDate)}`;
  return `- ${task.title}${about}, ${when}`;
}

export function digestEmail(input: {
  workspaceName: string;
  tasks: readonly DigestTask[];
  today: string;
  tasksUrl: string;
}): { subject: string; text: string } {
  const sorted = [...input.tasks].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const count = sorted.length;
  const noun = count === 1 ? "task" : "tasks";
  return {
    subject: `${count} ${noun} due today for ${input.workspaceName}`,
    text: [
      `You have ${count} open ${noun} in ${input.workspaceName} that ${count === 1 ? "is" : "are"} due today or overdue:`,
      "",
      ...sorted.map((t) => line(t, input.today)),
      "",
      `Open your tasks: ${input.tasksUrl}`,
      "",
      "RoundPath sends this digest on days you have tasks due.",
    ].join("\n"),
  };
}
