import "server-only";
import { z } from "zod";
import { UploadRejected } from "@/lib/upload-rules";
import { AuthorizationError } from "@/lib/session";

export type FieldErrors = Record<string, string>;

/** What every server action returns: data, or a message safe to show beside the form. */
export type ActionResult<T = null> =
  | { ok: true; data: T }
  | { ok: false; error: string; fieldErrors?: FieldErrors };

export function ok<T>(data: T): ActionResult<T> {
  return { ok: true, data };
}

export function fail(error: string, fieldErrors?: FieldErrors): { ok: false; error: string; fieldErrors?: FieldErrors } {
  return { ok: false, error, fieldErrors };
}

/** First message per field from a Zod error. */
export function zodFieldErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join(".") || "_";
    out[key] ??= issue.message;
  }
  return out;
}

/**
 * Converts a thrown error into an ActionResult. Known, user-facing errors pass their
 * message through; anything else is logged and replaced with a generic message.
 */
export function toActionError(error: unknown): { ok: false; error: string } {
  if (error instanceof AuthorizationError || error instanceof UploadRejected) {
    return { ok: false, error: error.message };
  }
  console.error("Server action failed", error);
  return { ok: false, error: "Something went wrong on our side. Try again in a moment." };
}
