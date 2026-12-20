"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import type { Actor } from "@/lib/api/actor";
import { authorizeDeveloperSettings, findSandbox } from "@/lib/api/sandbox";
import { endpointInputSchema, type EndpointInput } from "@/lib/webhooks/endpoint-input";
import {
  EndpointProblem,
  createEndpoint,
  deleteEndpoint,
  resendDelivery,
  rotateEndpointSecret,
  setEndpointActive,
} from "@/lib/webhooks/endpoints";

const envSchema = z.enum(["live", "test"]);
const idSchema = z.uuid();
export type WebhookEnv = z.infer<typeof envSchema>;

const NO_SANDBOX = "There’s no sandbox. Create it in Settings, API first.";
const GONE = "This endpoint no longer exists. Refresh the page.";

/**
 * The workspace the change applies to: the owner's workspace for live, its sandbox for test.
 * Resolved here from the slug, never from anything the browser sends.
 */
async function target(slug: string, env: unknown): Promise<{ workspaceId: string; actor: Actor } | { error: string }> {
  const { ctx, actor } = await authorizeDeveloperSettings(slug);
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) return { error: "Choose live or sandbox endpoints." };
  if (parsed.data === "live") return { workspaceId: ctx.workspace.id, actor };
  const sandbox = await findSandbox(ctx.workspace.id);
  return sandbox ? { workspaceId: sandbox.id, actor } : { error: NO_SANDBOX };
}

function problem(error: unknown) {
  if (error instanceof EndpointProblem) return fail(error.message, error.field ? { [error.field]: error.message } : undefined);
  return toActionError(error);
}

/** Adds an endpoint and returns its signing secret, shown once. Owners only. */
export async function createEndpointAction(slug: string, env: WebhookEnv, input: EndpointInput): Promise<ActionResult<{ secret: string }>> {
  try {
    const resolved = await target(slug, env);
    if ("error" in resolved) return fail(resolved.error);
    const parsed = endpointInputSchema.safeParse(input);
    if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
    const { secret } = await createEndpoint(resolved.workspaceId, parsed.data, resolved.actor);
    refresh();
    return ok({ secret });
  } catch (error) {
    return problem(error);
  }
}

/** Replaces an endpoint's signing secret and returns the new one, shown once. */
export async function rotateEndpointSecretAction(slug: string, env: WebhookEnv, endpointId: string): Promise<ActionResult<{ secret: string }>> {
  try {
    const resolved = await target(slug, env);
    if ("error" in resolved) return fail(resolved.error);
    const id = idSchema.safeParse(endpointId);
    const secret = id.success ? await rotateEndpointSecret(resolved.workspaceId, id.data, resolved.actor) : null;
    if (!secret) return fail(GONE);
    return ok({ secret });
  } catch (error) {
    return problem(error);
  }
}

/** Turns an endpoint on or off. */
export async function setEndpointActiveAction(slug: string, env: WebhookEnv, endpointId: string, active: boolean): Promise<ActionResult> {
  try {
    const resolved = await target(slug, env);
    if ("error" in resolved) return fail(resolved.error);
    const id = idSchema.safeParse(endpointId);
    if (!id.success || !(await setEndpointActive(resolved.workspaceId, id.data, active === true, resolved.actor))) return fail(GONE);
    refresh();
    return ok(null);
  } catch (error) {
    return problem(error);
  }
}

/** Deletes an endpoint and its delivery history. */
export async function deleteEndpointAction(slug: string, env: WebhookEnv, endpointId: string): Promise<ActionResult> {
  try {
    const resolved = await target(slug, env);
    if ("error" in resolved) return fail(resolved.error);
    const id = idSchema.safeParse(endpointId);
    if (!id.success || !(await deleteEndpoint(resolved.workspaceId, id.data, resolved.actor))) return fail(GONE);
    refresh();
    return ok(null);
  } catch (error) {
    return problem(error);
  }
}

/** Sends a past delivery's event again as a new delivery. */
export async function resendDeliveryAction(slug: string, env: WebhookEnv, deliveryId: string): Promise<ActionResult> {
  try {
    const resolved = await target(slug, env);
    if ("error" in resolved) return fail(resolved.error);
    const id = idSchema.safeParse(deliveryId);
    if (!id.success || !(await resendDelivery(resolved.workspaceId, id.data, resolved.actor))) {
      return fail("This delivery no longer exists. Refresh the page.");
    }
    refresh();
    return ok(null);
  } catch (error) {
    return problem(error);
  }
}
