import type { MetadataRoute } from "next";
import { env } from "@/lib/env";
import { absoluteUrl } from "@/lib/http";

/**
 * Signed-in areas, link and data room pages, invites, pitch forms and the API: private or
 * per-recipient, so never crawled. Paths end in "/" where a shorter prefix would also match
 * a public page (/d would block /directory).
 */
const PRIVATE_PATHS = [
  "/w/",
  "/app",
  "/account",
  "/review",
  "/lp",
  "/r/",
  "/room/",
  "/d/",
  "/u/",
  "/c/",
  "/verify/",
  "/invite/",
  "/onboarding",
  "/api/",
  "/apply/",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: PRIVATE_PATHS },
    sitemap: absoluteUrl("/sitemap.xml", env.APP_URL),
  };
}
