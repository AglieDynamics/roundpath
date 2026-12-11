import "server-only";
import { getDb, type Tx } from "@/db";
import { auditEvents } from "@/db/schema";

export type AuditEvent = {
  workspaceId?: string | null;
  actorType: "user" | "staff" | "api_key" | "ai" | "system" | "public";
  actorId?: string | null;
  /** Dotted verb, e.g. "file.download", "deck_link.create", "raise_investor.stage_change". */
  action: string;
  targetType?: string;
  targetId?: string;
  meta?: Record<string, unknown>;
  ip?: string | null;
  userAgent?: string | null;
};

/**
 * Appends to the audit log (views, downloads, edits, exports, API calls, AI actions).
 * Pass a transaction to record the event atomically with the change it describes.
 */
export async function recordAudit(event: AuditEvent, tx?: Tx): Promise<void> {
  await (tx ?? getDb()).insert(auditEvents).values({
    workspaceId: event.workspaceId ?? null,
    actorType: event.actorType,
    actorId: event.actorId ?? null,
    action: event.action,
    targetType: event.targetType,
    targetId: event.targetId,
    meta: event.meta,
    ip: event.ip ?? null,
    userAgent: event.userAgent?.slice(0, 400) ?? null,
  });
}
