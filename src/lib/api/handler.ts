import "server-only";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { canUse, canView } from "@/lib/entitlements";
import { clientIp } from "@/lib/http";
import type { Actor } from "./actor";
import { ApiError, zodDetails } from "./errors";
import { bearerToken } from "./key-format";
import { authenticateApiKey, touchApiKey } from "./keys";
import { hitRateLimit } from "./rate-limit";
import { API_REQUESTS_PER_MINUTE, API_WINDOW_MS, type LimitState } from "./rate-window";
import { findSandbox } from "./sandbox";
import { loadWorkspaceAccess } from "./workspace-access";

/**
 * Every /api/v1 request goes through handleApi: the key is checked (hash compared in constant
 * time), the plan must include the API, write calls need a write key, each key may make 600
 * requests a minute, test keys act on the sandbox, and every authenticated call is audited.
 * Errors leave in the one envelope from ./errors.
 */

export type Scope = "read" | "write";

export type ApiContext = {
  keyId: string;
  /** The workspace the call acts on: the investor's, or its sandbox for test keys. */
  workspaceId: string;
  workspaceName: string;
  livemode: boolean;
  actor: Actor;
};

const NO_STORE = { "Cache-Control": "no-store" };

export function apiJson(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: NO_STORE });
}

export function apiNoContent(): Response {
  return new Response(null, { status: 204, headers: NO_STORE });
}

function errorResponse(error: ApiError, extra: Record<string, string> = {}): Response {
  return Response.json(error.toBody(), { status: error.status, headers: { ...NO_STORE, ...extra } });
}

function limitHeaders(limit: LimitState): Record<string, string> {
  return {
    "X-RateLimit-Limit": String(limit.limit),
    "X-RateLimit-Remaining": String(limit.remaining),
    "X-RateLimit-Reset": String(Math.floor(limit.resetAt.getTime() / 1000)),
  };
}

type Authorized = { ok: true; context: ApiContext } | { ok: false; error: ApiError };

async function authorize(request: Request, scope: Scope): Promise<Authorized> {
  const token = bearerToken(request.headers.get("authorization"));
  if (!token) return { ok: false, error: new ApiError("unauthorized", "Send your API key in the header Authorization: Bearer <key>.") };
  const key = await authenticateApiKey(token);
  if (!key) return { ok: false, error: new ApiError("unauthorized", "That API key isn’t valid. It may have been revoked.") };

  const owner = await loadWorkspaceAccess(key.workspaceId);
  if (!owner || owner.workspace.kind !== "investor" || owner.workspace.sandboxOf) {
    return { ok: false, error: new ApiError("forbidden", "This key’s workspace can’t use the API.") };
  }
  const allowed = scope === "read" ? canView(owner.access, "api") : canUse(owner.access, "api");
  if (!allowed) {
    const message =
      owner.access.mode === "read_only" && canView(owner.access, "api")
        ? "This workspace is read-only after its plan ended. Reads still work; choose a plan to make changes."
        : "The API is part of Investor Fund. This workspace’s plan doesn’t include it.";
    return { ok: false, error: new ApiError("forbidden", message) };
  }
  if (scope === "write" && !key.canWrite) {
    return { ok: false, error: new ApiError("forbidden", "This key can only read. Create a key with write access to make changes.") };
  }

  let target = { id: owner.workspace.id, name: owner.workspace.name };
  if (key.env === "test") {
    const sandbox = await findSandbox(owner.workspace.id);
    if (!sandbox) {
      return { ok: false, error: new ApiError("sandbox_missing", "Test keys act on the sandbox, and this workspace has none. An owner can create it in Settings, API.") };
    }
    target = { id: sandbox.id, name: sandbox.name };
  }
  return {
    ok: true,
    context: {
      keyId: key.id,
      workspaceId: target.id,
      workspaceName: target.name,
      livemode: key.env === "live",
      actor: {
        actorType: "api_key",
        actorId: key.id,
        ip: clientIp(request.headers),
        userAgent: request.headers.get("user-agent"),
      },
    },
  };
}

export async function handleApi(request: Request, scope: Scope, run: (api: ApiContext) => Promise<Response>): Promise<Response> {
  const auth = await authorize(request, scope);
  if (!auth.ok) return errorResponse(auth.error);
  const api = auth.context;

  const limit = await hitRateLimit(`api:${api.keyId}`, API_REQUESTS_PER_MINUTE, API_WINDOW_MS);
  let response: Response;
  if (!limit.allowed) {
    response = errorResponse(
      new ApiError("rate_limited", `Each key may make ${API_REQUESTS_PER_MINUTE} requests a minute. Wait ${limit.retryAfterSeconds} seconds.`),
      { "Retry-After": String(limit.retryAfterSeconds) },
    );
  } else {
    await touchApiKey(api.keyId);
    try {
      response = await run(api);
    } catch (error) {
      if (error instanceof ApiError) {
        response = errorResponse(error);
      } else {
        console.error("API request failed", error);
        response = errorResponse(new ApiError("internal_error", "Something went wrong on our side. Try again in a moment."));
      }
    }
  }
  for (const [name, value] of Object.entries(limitHeaders(limit))) response.headers.set(name, value);

  await recordAudit({
    workspaceId: api.workspaceId,
    actorType: "api_key",
    actorId: api.keyId,
    action: "api.request",
    meta: { method: request.method, path: new URL(request.url).pathname, status: response.status, livemode: api.livemode },
    ip: api.actor.ip,
    userAgent: api.actor.userAgent,
  });
  return response;
}

// ---------- input ----------

const MAX_JSON_BYTES = 64 * 1024;

/** Reads and validates a JSON body: 415 for other types, 413 when too large, 400 when malformed, 422 when invalid. */
export async function readJson<T extends z.ZodType>(request: Request, schema: T): Promise<z.output<T>> {
  const type = request.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) {
    throw new ApiError("unsupported_media_type", "Send the body as JSON with Content-Type: application/json.");
  }
  if (Number(request.headers.get("content-length") ?? 0) > MAX_JSON_BYTES) {
    throw new ApiError("payload_too_large", `JSON bodies can be up to ${MAX_JSON_BYTES / 1024} KB.`);
  }
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_JSON_BYTES) throw new ApiError("payload_too_large", `JSON bodies can be up to ${MAX_JSON_BYTES / 1024} KB.`);
  return parseWith(schema, parseJsonText(text));
}

export function parseJsonText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // Malformed JSON is the caller's mistake: answered as a 400 with a plain message.
    throw new ApiError("invalid_request", "The body isn’t valid JSON.");
  }
}

export function parseWith<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ApiError("validation_failed", "Some fields need changes.", zodDetails(parsed.error));
  return parsed.data;
}

/** Validates query parameters; problems are a 400 with one detail per parameter. */
export function readQuery<T extends z.ZodType>(request: Request, schema: T): z.output<T> {
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const parsed = schema.safeParse(params);
  if (!parsed.success) throw new ApiError("invalid_request", "Some query parameters aren’t valid.", zodDetails(parsed.error));
  return parsed.data;
}

/** A path id; anything that isn't a UUID can't exist, so it is a plain 404. */
export function readId(value: string, what: string): string {
  if (!z.uuid().safeParse(value).success) throw new ApiError("not_found", `${what} not found.`);
  return value;
}
