/** Webhook event names and labels. Pure: safe for client and server. */

export const WEBHOOK_EVENTS = [
  "application.submitted",
  "application.validated",
  "application.scored",
  "application.reviewed",
  "deal.stage_changed",
  "position.marked",
  "update.received",
] as const;

export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export const WEBHOOK_EVENT_DESCRIPTION: Record<WebhookEvent, string> = {
  "application.submitted": "A founder sent an application through your form or the API",
  "application.validated": "Submission checks finished for an application",
  "application.scored": "An application’s fit score and deck scorecard are ready, or scoring failed; sent again when a human review you paid for is released",
  "application.reviewed": "Someone moved an application to screening, asked for more, passed or invested",
  "deal.stage_changed": "A deal moved to another stage",
  "position.marked": "A position got a new mark",
  "update.received": "A portfolio company posted its monthly update",
};

export function isWebhookEvent(value: string): value is WebhookEvent {
  return (WEBHOOK_EVENTS as readonly string[]).includes(value);
}
