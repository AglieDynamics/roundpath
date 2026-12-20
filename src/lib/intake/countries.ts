import "server-only";
import { asc, isNotNull } from "drizzle-orm";
import { cacheLife, cacheTag } from "next/cache";
import { getDb } from "@/db";
import { investors } from "@/db/schema";
import { INVESTORS_CACHE_TAG } from "@/lib/directory/investors";

export type CountryData = {
  /** Country names as the directory spells them; theses use the same names. */
  countries: string[];
  /** Country to region, for "same region" geography fits. */
  countryRegion: Record<string, string>;
};

/** Countries and regions from the investor directory, cached with the directory. */
export async function getCountryData(): Promise<CountryData> {
  "use cache";
  cacheLife("hours");
  cacheTag(INVESTORS_CACHE_TAG);

  const rows = await getDb()
    .selectDistinct({ country: investors.country, region: investors.region })
    .from(investors)
    .where(isNotNull(investors.country))
    .orderBy(asc(investors.country));
  const countryRegion: Record<string, string> = {};
  const countries: string[] = [];
  for (const row of rows) {
    if (!row.country) continue;
    if (!countries.includes(row.country)) countries.push(row.country);
    if (row.region && !countryRegion[row.country]) countryRegion[row.country] = row.region;
  }
  return { countries, countryRegion };
}
