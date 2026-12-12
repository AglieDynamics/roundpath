import Link from "next/link";
import { money, multiple, percent } from "@/lib/format";
import type { VehicleMetrics } from "@/lib/portfolio/metrics";
import type { VehicleRow } from "@/lib/portfolio/vehicles";
import s from "./home.module.css";

/**
 * Headline fund metrics per vehicle, as on the Fund page (which shows the inputs behind
 * every figure). Gross multiples; IRR is net of fees and expenses, before carry.
 */
export function FundTiles({ slug, books }: { slug: string; books: { vehicle: VehicleRow; metrics: VehicleMetrics }[] }) {
  if (books.length === 0) return null;
  return (
    <section className={s.section} aria-labelledby="fund-title">
      <h2 id="fund-title">Fund metrics</h2>
      <div className={s.fundGrid}>
        {books.map(({ vehicle, metrics }) => (
          <Link key={vehicle.id} href={`/w/${slug}/portfolio/fund?vehicle=${vehicle.id}`} className={s.fundCard}>
            <span className={s.fundName}>{vehicle.name}</span>
            <dl className={s.fundStats}>
              <div>
                <dt>Net asset value</dt>
                <dd className="num">{money(metrics.nav, vehicle.currency)}</dd>
              </div>
              <div>
                <dt>TVPI</dt>
                <dd className="num">{multiple(metrics.gross.tvpi)}</dd>
              </div>
              <div>
                <dt>DPI</dt>
                <dd className="num">{multiple(metrics.gross.dpi)}</dd>
              </div>
              <div>
                <dt>Net IRR</dt>
                <dd className="num">{percent(metrics.net.irr, { ratio: true })}</dd>
              </div>
            </dl>
            {metrics.shortHistory ? <span className={s.fundNote}>Under a year of history: IRR is indicative.</span> : null}
          </Link>
        ))}
      </div>
    </section>
  );
}
