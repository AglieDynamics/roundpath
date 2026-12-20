/**
 * The API's error envelope. Every error response has the same shape:
 *
 *   { "error": { "code": "validation_failed", "message": "…", "details": [{ "field": "website", "message": "…" }] } }
 *
 * `code` is stable for programs; `message` is plain words for people. Pure.
 */
import type { z } from "zod";

export const ERROR_STATUS = {
  invalid_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  sandbox_missing: 409,
  payload_too_large: 413,
  unsupported_media_type: 415,
  validation_failed: 422,
  rate_limited: 429,
  internal_error: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;
export type ErrorDetail = { field: string; message: string };
export type ErrorBody = { error: { code: ErrorCode; message: string; details?: ErrorDetail[] } };

/** Thrown inside API handlers; turned into the envelope by the request wrapper. */
export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly details: ErrorDetail[] | undefined;

  constructor(code: ErrorCode, message: string, details?: ErrorDetail[]) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.details = details;
  }

  get status(): number {
    return ERROR_STATUS[this.code];
  }

  toBody(): ErrorBody {
    return { error: { code: this.code, message: this.message, ...(this.details?.length ? { details: this.details } : {}) } };
  }
}

/** One detail per Zod issue, with a dotted field path. */
export function zodDetails(error: z.ZodError): ErrorDetail[] {
  return error.issues.map((issue) => ({ field: issue.path.map(String).join(".") || "body", message: issue.message }));
}

/** Details from field errors keyed by field name, as the shared intake code returns them. */
export function fieldDetails(fieldErrors: Readonly<Record<string, string>>): ErrorDetail[] {
  return Object.entries(fieldErrors).map(([field, message]) => ({ field, message }));
}

export function validationFailed(details: ErrorDetail[], message = "Some fields need changes."): ApiError {
  return new ApiError("validation_failed", message, details);
}

export const notFound = (what: string) => new ApiError("not_found", `${what} not found.`);
