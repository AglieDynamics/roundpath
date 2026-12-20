import type { MetadataRoute } from "next";
import { connection } from "next/server";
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

/** Built per request (`connection`), so the build doesn't need APP_URL. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection();
  return {
    rules: { userAgent: "*", allow: "/", disallow: PRIVATE_PATHS },
    sitemap: absoluteUrl("/sitemap.xml", env.APP_URL),
  };
}
