/** Fixed-window rate limit arithmetic. Pure and clock-injected. */

export const API_REQUESTS_PER_MINUTE = 600;
export const API_WINDOW_MS = 60_000;

/** Start of the fixed window `now` falls in. */
export function windowStartFor(now: Date, windowMs: number): Date {
  return new Date(Math.floor(now.getTime() / windowMs) * windowMs);
}

export type LimitState = { allowed: boolean; limit: number; remaining: number; resetAt: Date; retryAfterSeconds: number };

/** What a counter reading means for the caller: allowed or not, how many are left, when it resets. */
export function limitState(count: number, limit: number, now: Date, windowMs: number): LimitState {
  const resetAt = new Date(windowStartFor(now, windowMs).getTime() + windowMs);
  return {
    allowed: count <= limit,
    limit,
    remaining: Math.max(0, limit - count),
    resetAt,
    retryAfterSeconds: Math.max(1, Math.ceil((resetAt.getTime() - now.getTime()) / 1000)),
  };
}
