import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { env } from "@/lib/env";
import { absoluteUrl } from "@/lib/http";
import { LEGAL_LAST_UPDATED, LEGAL_PAGES } from "@/lib/legal";

/** The public marketing and tool pages. Everything else is signed in or per recipient (see robots.ts). */
const PUBLIC_PAGES: MetadataRoute.Sitemap = [
  { url: "/", changeFrequency: "weekly", priority: 1 },
  { url: "/match", changeFrequency: "monthly", priority: 0.8 },
  { url: "/directory", changeFrequency: "weekly", priority: 0.8 },
  { url: "/evaluate", changeFrequency: "monthly", priority: 0.7 },
  ...LEGAL_PAGES.map((page) => ({
    url: page.href,
    lastModified: LEGAL_LAST_UPDATED,
    changeFrequency: "yearly" as const,
    priority: 0.3,
  })),
];

/** Built per request (`connection`), so the build doesn't need APP_URL. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  return PUBLIC_PAGES.map((page) => ({ ...page, url: absoluteUrl(page.url, env.APP_URL) }));
}
