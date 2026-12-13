import type { NextConfig } from "next";

/** Headers for every response: no MIME sniffing, lean referrers, no device APIs. */
const baseHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

/** No framing anywhere (clickjacking), except the embeddable pitch form below. */
const noFraming = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
];

/**
 * The pitch form at /apply/{slug}?embed=1 is what the Investor Fund embed script frames on the
 * investor's own site, so it may be framed by any https page. The page renders the embedded
 * form only for plans with the embed; for other plans it shows a link to the hosted form.
 */
const embedQuery = [{ type: "query" as const, key: "embed", value: "1" }];

const nextConfig: NextConfig = {
  async headers() {
    return [
      { source: "/:path*", headers: baseHeaders },
      { source: "/:path((?!apply/[^/]+$).*)", headers: noFraming },
      { source: "/apply/:slug", missing: embedQuery, headers: noFraming },
      { source: "/apply/:slug", has: embedQuery, headers: [{ key: "Content-Security-Policy", value: "frame-ancestors https:" }] },
    ];
  },
  cacheComponents: true,
  partialPrefetching: true,
};

export default nextConfig;
