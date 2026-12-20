"use client";

import { useState, useTransition } from "react";
import { createTaskAction } from "@/app/(app)/w/[slug]/raise/tasks/actions";
import { Button } from "@/components/ui/Button";
import { SelectField, TextField } from "@/components/ui/Field";
import { Alert } from "@/components/ui/States";
import type { ActionResult } from "@/lib/action-result";
import type { InvestorOption, MemberOption } from "@/lib/raise/tasks";
import s from "./tasks.module.css";

/**
 * Adds a task. On the task list it offers every investor on the board; on an investor's
 * page it is fixed to that investor.
 */
export function AddTaskForm({
  slug,
  members,
  investors,
  investorId,
  disabled = false,
}: {
  slug: string;
  members: MemberOption[];
  /** Investors to pick from; leave out when `investorId` fixes the investor. */
  investors?: InvestorOption[];
  investorId?: string;
  disabled?: boolean;
}) {
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {};
  const assignees = members.filter((m) => m.role !== "viewer");

  return (
    <form
      className={[s.form, investors ? "" : s.formCompact].filter(Boolean).join(" ")}
      aria-label="Add a task"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        start(async () => {
          const r = await createTaskAction(slug, data);
          setResult(r);
          if (r.ok) form.reset();
        });
      }}
    >
      <TextField label="Task" name="title" required maxLength={200} placeholder="Send the data room" autoComplete="off" disabled={disabled} error={errors.title} />
      <TextField label="Due" name="dueDate" type="date" disabled={disabled} error={errors.dueDate} />
      <SelectField
        label="Assignee"
        name="assigneeId"
        defaultValue=""
        disabled={disabled}
        options={[{ value: "", label: "Anyone on the team" }, ...assignees.map((m) => ({ value: m.userId, label: m.name }))]}
        error={errors.assigneeId}
      />
      {investors ? (
        <SelectField
          label="Investor"
          name="raiseInvestorId"
          defaultValue=""
          disabled={disabled}
          options={[{ value: "", label: "No investor" }, ...investors.map((i) => ({ value: i.id, label: i.name }))]}
          error={errors.raiseInvestorId}
        />
      ) : (
        <input type="hidden" name="raiseInvestorId" value={investorId ?? ""} />
      )}
      <Button type="submit" disabled={disabled || pending}>
        {pending ? "Adding…" : "Add task"}
      </Button>
      {result && !result.ok ? (
        <div className={s.formError}>
          <Alert tone="error">{result.error}</Alert>
        </div>
      ) : null}
    </form>
  );
}
