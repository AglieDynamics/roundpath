import "server-only";
import type { z } from "zod";
import { apiFailure, ProviderError, type ProviderFailure } from "./errors";

const TIMEOUT_MS = 15_000;

type ProviderRequest<T> = {
  /** Who is being called, for error messages ("Gmail", "Microsoft sign-in"). */
  service: string;
  url: string;
  schema: z.ZodType<T>;
  init?: RequestInit;
  /** How an error status is classified; API errors by default. */
  classify?: (status: number, body: unknown) => ProviderFailure;
};

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

/**
 * Calls a Google or Microsoft endpoint and validates the JSON answer. Every failure becomes a
 * `ProviderError`; its message names the service and status only, never the URL or a token.
 */
export async function providerJson<T>({ service, url, schema, init, classify = apiFailure }: ProviderRequest<T>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    // Timeouts, refused connections and DNS failures: worth retrying later.
    const reason = error instanceof Error ? error.name : "network error";
    throw new ProviderError("unavailable", null, `${service} could not be reached (${reason})`);
  }
  const body = parseJson(await response.text());
  if (!response.ok) {
    throw new ProviderError(classify(response.status, body), response.status, `${service} answered ${response.status}`);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ProviderError("rejected", response.status, `${service} sent an unexpected response`);
  return parsed.data;
}

/** Form-encoded POST, as OAuth token endpoints expect. */
export function formPost(fields: Record<string, string>): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(fields).toString(),
  };
}

export function bearer(accessToken: string, extra?: Record<string, string>): RequestInit {
  return { headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json", ...extra } };
}
