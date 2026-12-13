"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { createApiKey, createKeySchema, revokeApiKey } from "@/lib/api/keys";
import { authorizeDeveloperSettings, createSandbox, deleteSandbox, findSandbox } from "@/lib/api/sandbox";

const keyIdSchema = z.uuid();

/** Creates an API key and returns it in full: the only time anyone sees it. Owners only. */
export async function createApiKeyAction(
  slug: string,
  input: z.input<typeof createKeySchema>,
): Promise<ActionResult<{ key: string; prefix: string }>> {
  try {
    const { ctx, actor } = await authorizeDeveloperSettings(slug);
    const parsed = createKeySchema.safeParse(input);
    if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error));
    if (parsed.data.env === "test" && !(await findSandbox(ctx.workspace.id))) {
      return fail("Create the sandbox first: test keys act only on it.", { env: "Create the sandbox below first" });
    }
    const created = await createApiKey(ctx.workspace.id, parsed.data, actor);
    refresh();
    return ok(created);
  } catch (error) {
    return toActionError(error);
  }
}

/** Revokes a key; calls made with it fail from now on. Owners only. */
export async function revokeApiKeyAction(slug: string, keyId: string): Promise<ActionResult> {
  try {
    const { ctx, actor } = await authorizeDeveloperSettings(slug);
    const id = keyIdSchema.safeParse(keyId);
    if (!id.success || !(await revokeApiKey(ctx.workspace.id, id.data, actor))) return fail("This key was already revoked.");
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

/** Creates the sandbox with the workspace's members and labelled sample data. Owners only. */
export async function createSandboxAction(slug: string): Promise<ActionResult<{ slug: string }>> {
  try {
    const { ctx, actor } = await authorizeDeveloperSettings(slug);
    const sandbox = await createSandbox(ctx.workspace, actor);
    refresh();
    return ok({ slug: sandbox.slug });
  } catch (error) {
    return toActionError(error);
  }
}

/** Deletes the sandbox and its data, and revokes the test keys. Owners only. */
export async function deleteSandboxAction(slug: string): Promise<ActionResult> {
  try {
    const { ctx, actor } = await authorizeDeveloperSettings(slug);
    if (!(await deleteSandbox(ctx.workspace.id, actor))) return fail("There’s no sandbox to delete.");
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
