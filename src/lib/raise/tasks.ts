import "server-only";
import { and, asc, desc, eq, isNotNull, isNull, lte, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { raiseInvestors, tasks, user, workspaceMembers } from "@/db/schema";
import { isoDate } from "@/lib/format";
import type { MemberRole } from "@/lib/session";

/** relatedType for tasks about an investor on the raise board. */
export const RAISE_INVESTOR_TASK = "raise_investor";

export type TaskItem = {
  id: string;
  title: string;
  dueDate: string | null;
  /** Calendar day the task was completed (YYYY-MM-DD), so server and browser render the same date. */
  doneOn: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  investor: { id: string; name: string } | null;
};

type TaskQuery = {
  status: "open" | "done";
  /** Only tasks due on or before this day (YYYY-MM-DD). */
  dueBy?: string;
  /** Only tasks about this board investor. */
  raiseInvestorId?: string;
  limit?: number;
};

/** The workspace's tasks: open ones by due date (undated last), done ones latest first. */
export async function listTasks(workspaceId: string, query: TaskQuery): Promise<TaskItem[]> {
  const filters: SQL[] = [eq(tasks.workspaceId, workspaceId), query.status === "open" ? isNull(tasks.doneAt) : isNotNull(tasks.doneAt)];
  if (query.dueBy) filters.push(lte(tasks.dueDate, query.dueBy));
  if (query.raiseInvestorId) {
    filters.push(eq(tasks.relatedType, RAISE_INVESTOR_TASK), eq(tasks.relatedId, query.raiseInvestorId));
  }

  const rows = await getDb()
    .select({
      id: tasks.id,
      title: tasks.title,
      dueDate: tasks.dueDate,
      doneAt: tasks.doneAt,
      assigneeId: tasks.assigneeId,
      assigneeName: user.name,
      investorId: raiseInvestors.id,
      investorName: raiseInvestors.name,
    })
    .from(tasks)
    .leftJoin(
      raiseInvestors,
      and(
        eq(tasks.relatedType, RAISE_INVESTOR_TASK),
        eq(raiseInvestors.id, tasks.relatedId),
        eq(raiseInvestors.workspaceId, tasks.workspaceId),
      ),
    )
    .leftJoin(user, eq(user.id, tasks.assigneeId))
    .where(and(...filters))
    .orderBy(
      ...(query.status === "open"
        ? [sql`${tasks.dueDate} asc nulls last`, asc(tasks.createdAt)]
        : [desc(tasks.doneAt)]),
    )
    .limit(query.limit ?? 200);

  return rows.map(({ investorId, investorName, doneAt, ...t }) => ({
    ...t,
    doneOn: doneAt ? isoDate(doneAt) : null,
    investor: investorId && investorName ? { id: investorId, name: investorName } : null,
  }));
}

export type MemberOption = { userId: string; name: string; email: string; role: MemberRole };

export async function listMembers(workspaceId: string): Promise<MemberOption[]> {
  return getDb()
    .select({ userId: user.id, name: user.name, email: user.email, role: workspaceMembers.role })
    .from(workspaceMembers)
    .innerJoin(user, eq(user.id, workspaceMembers.userId))
    .where(eq(workspaceMembers.workspaceId, workspaceId))
    .orderBy(asc(user.name));
}

export type InvestorOption = { id: string; name: string };

/** Investors on the round's board, for linking a task to one. */
export async function listInvestorOptions(workspaceId: string, roundId: string): Promise<InvestorOption[]> {
  return getDb()
    .select({ id: raiseInvestors.id, name: raiseInvestors.name })
    .from(raiseInvestors)
    .where(and(eq(raiseInvestors.workspaceId, workspaceId), eq(raiseInvestors.roundId, roundId)))
    .orderBy(asc(raiseInvestors.name));
}
