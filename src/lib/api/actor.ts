import "server-only";
import type { Tx } from "@/db";
import { recordAudit } from "@/lib/audit";

/** Who made a change: a signed-in member, an API key, a public visitor or the system. */
export type Actor = {
  actorType: "user" | "api_key" | "public" | "system";
  actorId: string | null;
  ip: string | null;
  userAgent: string | null;
};

export const SYSTEM_ACTOR: Actor = { actorType: "system", actorId: null, ip: null, userAgent: null };

/** Records an audit event attributed to the actor, optionally inside a transaction. */
export function auditAs(
  actor: Actor,
  event: { workspaceId: string; action: string; targetType: string; targetId: string; meta?: Record<string, unknown> },
  tx?: Tx,
): Promise<void> {
  return recordAudit({ ...event, actorType: actor.actorType, actorId: actor.actorId, ip: actor.ip, userAgent: actor.userAgent }, tx);
}
