import "server-only";

/** Client IP from the platform's forwarding headers (first hop). */
export function clientIp(h: Headers): string | null {
  const forwarded = h.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || null;
  return h.get("x-real-ip");
}

/** Absolute URL on this app, for emails and links sent outside the browser. */
export function absoluteUrl(path: string, appUrl: string): string {
  return new URL(path, appUrl).toString();
}
