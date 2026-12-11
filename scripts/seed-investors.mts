/**
 * Loads the investor directory from data/investors.json into the investors table.
 * Idempotent: existing rows are updated in place. Run: pnpm db:seed:investors
 */
import { readFile } from "node:fs/promises";
import postgres from "postgres";

type SourceRow = {
  i: string;
  n: string;
  t: string;
  c?: string;
  r?: string;
  l?: string;
  w?: string;
  fv?: string;
  li?: string;
  d?: string;
  s?: string;
  x?: number[];
  sf?: string;
  g?: number;
  ig?: string;
  ch?: string;
  lo?: number;
  hi?: number;
  fs?: string;
  fm?: number;
  fy?: number;
  ni?: number;
  ld?: string;
  sl?: number;
  a?: number;
  tr?: number;
  rs?: number;
};

type Source = { meta: { sectors: string[]; count: number }; rows: SourceRow[] };

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

const source = JSON.parse(await readFile("data/investors.json", "utf8")) as Source;
const sql = postgres(url, { max: 1 });

const httpsOnly = (u?: string) => (u && /^https?:\/\//i.test(u) ? u : null);

const records = source.rows.map((r) => ({
  id: r.i,
  name: r.n,
  type: r.t,
  country: r.c ?? null,
  region: r.r ?? null,
  location: r.l ?? null,
  website: httpsOnly(r.w),
  favicon_url: httpsOnly(r.fv),
  linkedin_url: httpsOnly(r.li),
  description: r.d ?? null,
  stage_codes: r.s ?? null,
  sectors: (r.x ?? []).map((i) => source.meta.sectors[i]).filter((s): s is string => Boolean(s)),
  sector_focus_text: r.sf ?? null,
  generalist: r.g === 1,
  investment_geography: r.ig ?? null,
  cheque_text: r.ch ?? null,
  cheque_min_usd: r.lo ?? null,
  cheque_max_usd: r.hi ?? null,
  fund_size_text: r.fs ?? null,
  fund_size_usd_m: r.fm ?? null,
  fund_year: r.fy ?? null,
  investment_count: r.ni ?? null,
  can_lead: r.ld ? r.ld.toLowerCase() === "yes" : null,
  source_list_count: r.sl ?? 1,
  extra: { a: r.a ?? null, tr: r.tr ?? null, rs: r.rs ?? null },
}));

const BATCH = 1000;
try {
  for (let i = 0; i < records.length; i += BATCH) {
    const batch = records.slice(i, i + BATCH);
    await sql`
      insert into investors ${sql(batch)}
      on conflict (id) do update set
        name = excluded.name, type = excluded.type, country = excluded.country,
        region = excluded.region, location = excluded.location, website = excluded.website,
        favicon_url = excluded.favicon_url, linkedin_url = excluded.linkedin_url,
        description = excluded.description, stage_codes = excluded.stage_codes,
        sectors = excluded.sectors, sector_focus_text = excluded.sector_focus_text,
        generalist = excluded.generalist, investment_geography = excluded.investment_geography,
        cheque_text = excluded.cheque_text, cheque_min_usd = excluded.cheque_min_usd,
        cheque_max_usd = excluded.cheque_max_usd, fund_size_text = excluded.fund_size_text,
        fund_size_usd_m = excluded.fund_size_usd_m, fund_year = excluded.fund_year,
        investment_count = excluded.investment_count, can_lead = excluded.can_lead,
        source_list_count = excluded.source_list_count, extra = excluded.extra,
        updated_at = now()`;
  }
  console.log(`Loaded ${records.length} investors (source count ${source.meta.count}).`);
} finally {
  await sql.end();
}
