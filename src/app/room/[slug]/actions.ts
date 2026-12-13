"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { fail, ok, toActionError, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { clientIp } from "@/lib/http";
import { isRoomCode, normalizeCode } from "@/lib/raise/data-room-access";
import {
  currentRoomState,
  findRoomGrant,
  leaveRoom,
  sendRoomCode,
  verifyRoomCode,
  type RequestMeta,
} from "@/lib/raise/data-room-public";
import { ROOM_CODE_LENGTH, ROOM_CODE_TTL_MINUTES } from "@/lib/raise/data-room-rules";

/**
 * Public actions for the data room. No session: the room slug is the capability, and the
 * one-time code proves the viewer controls the email the room was shared with.
 */

const UNAVAILABLE = "This data room isn’t available any more. Reload the page to see why.";

async function requestMeta(): Promise<RequestMeta> {
  const h = await headers();
  return { ip: clientIp(h), userAgent: h.get("user-agent") };
}

async function activeGrant(slug: string) {
  const grant = await findRoomGrant(slug);
  return grant && currentRoomState(grant) === "active" ? grant : null;
}

/** Emails a one-time code to the address the room was shared with. */
export async function sendRoomCodeAction(slug: string): Promise<ActionResult> {
  try {
    const meta = await requestMeta();
    const grant = await activeGrant(slug);
    if (!grant) return fail(UNAVAILABLE);
    const result = await sendRoomCode(grant, meta);
    if (result === "too_many") return fail("Too many codes were sent. Wait an hour, then ask for a new one.");
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}

const verifySchema = z.object({
  code: z
    .string()
    .transform(normalizeCode)
    .refine(isRoomCode, `Enter the ${ROOM_CODE_LENGTH}-digit code from the email`),
});

/** Checks the code. On a match the access cookie is set and the page re-renders as the room. */
export async function verifyRoomCodeAction(slug: string, input: z.input<typeof verifySchema>): Promise<ActionResult> {
  try {
    const parsed = verifySchema.safeParse(input);
    if (!parsed.success) return fail("Check the code.", zodFieldErrors(parsed.error));
    const meta = await requestMeta();
    const grant = await activeGrant(slug);
    if (!grant) return fail(UNAVAILABLE);

    const result = await verifyRoomCode(grant, parsed.data.code, meta);
    switch (result) {
      case "verified":
        refresh();
        return ok(null);
      case "wrong":
        return fail("That code isn’t right.", { code: "Check the code in the latest email and try again" });
      case "expired":
        return fail(
          `That code has expired. Codes work for ${ROOM_CODE_TTL_MINUTES} minutes, in the browser that asked for them. Send a new one.`,
        );
      case "too_many":
        return fail("Too many tries. Send a new code, or wait a while and try again.");
    }
  } catch (error) {
    return toActionError(error);
  }
}

/** Signs this browser out of the room, e.g. on a shared computer. */
export async function leaveRoomAction(slug: string): Promise<ActionResult> {
  try {
    if (!(await findRoomGrant(slug))) return ok(null);
    await leaveRoom(slug);
    refresh();
    return ok(null);
  } catch (error) {
    return toActionError(error);
  }
}
