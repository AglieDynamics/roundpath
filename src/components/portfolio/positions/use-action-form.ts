"use client";

import { useState, useTransition } from "react";
import type { ActionResult, FieldErrors } from "@/lib/action-result";

type Failure = { error: string; fieldErrors: FieldErrors };

/**
 * Runs a server action from a form's onSubmit inside a transition, keeping what the person
 * typed when it fails: the general error for an Alert and field errors for inline messages.
 */
export function useActionForm() {
  const [failure, setFailure] = useState<Failure | null>(null);
  const [pending, start] = useTransition();

  function run<T>(action: () => Promise<ActionResult<T>>, onSuccess: (data: T) => void) {
    start(async () => {
      const result = await action();
      if (!result.ok) {
        setFailure({ error: result.error, fieldErrors: result.fieldErrors ?? {} });
        return;
      }
      setFailure(null);
      onSuccess(result.data);
    });
  }

  return { pending, failure, errors: failure?.fieldErrors ?? {}, run };
}

/** A form field's value as a string ("" when absent). */
export function field(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
}
