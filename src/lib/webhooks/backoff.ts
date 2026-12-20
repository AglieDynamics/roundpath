/**
 * Retry schedule for webhook deliveries: exponential backoff from one minute, doubling up to
 * six hours between attempts, for 24 hours after the event. Any response outside 2xx, a
 * timeout or a refused connection counts as a failure. Pure and clock-injected.
 */

export const RETRY_WINDOW_MS = 24 * 60 * 60_000;
export const DELIVERY_TIMEOUT_MS = 10_000;
const FIRST_RETRY_MS = 60_000;
const MAX_RETRY_DELAY_MS = 6 * 60 * 60_000;
/** Characters of the receiver's response kept for the deliveries list. */
export const RESPONSE_SNIPPET_CHARS = 500;

/** Delay before the next attempt, after `attempts` failed ones (1 → one minute, 2 → two, …). */
export function retryDelayMs(attempts: number): number {
  const exponent = Math.max(0, Math.min(attempts - 1, 20));
  return Math.min(FIRST_RETRY_MS * 2 ** exponent, MAX_RETRY_DELAY_MS);
}

/** When to try again after a failed attempt, or null once the 24-hour window has run out. */
export function nextAttemptAt(attempts: number, now: Date, giveUpAt: Date): Date | null {
  const next = new Date(now.getTime() + retryDelayMs(attempts));
  if (now.getTime() >= giveUpAt.getTime()) return null;
  return next.getTime() > giveUpAt.getTime() ? giveUpAt : next;
}

export function giveUpAtFor(createdAt: Date): Date {
  return new Date(createdAt.getTime() + RETRY_WINDOW_MS);
}

export function isSuccessStatus(status: number): boolean {
  return status >= 200 && status < 300;
}
