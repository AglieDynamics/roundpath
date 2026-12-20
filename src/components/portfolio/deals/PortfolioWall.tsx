import { Pill } from "@/components/ui/Layout";
import { SoftWall } from "@/components/ui/SoftWall";
import { money } from "@/lib/format";
import { loadSourcing, type SourcingEntry } from "@/lib/portfolio/sourcing";
import { summariseThesis, type Thesis } from "@/lib/portfolio/thesis";
import type { WorkspaceContext } from "@/lib/session";
import { COMPANY_STAGE_LABEL, DEAL_STAGE_LABEL } from "@/lib/taxonomy";
import s from "./deals.module.css";

const EMPTY_COLUMNS = ["screening", "diligence"] as const;

function WallPreview({ thesis, matches }: { thesis: Thesis | null; matches: SourcingEntry[] }) {
  return (
    <div className={s.preview}>
      <section className={s.column} aria-label="Your thesis">
        <header className={s.columnHead}>
          <h3>Your thesis</h3>
        </header>
        {thesis ? (
          <dl className={s.factList}>
            {summariseThesis(thesis).map((line) => (
              <div key={line.label}>
                <dt>{line.label}</dt>
                <dd>{line.value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className={s.columnEmpty}>Set your thesis in Sourcing to rank listed startups.</p>
        )}
      </section>
      <div className={s.previewBoard}>
        <section className={s.column} aria-label={`${DEAL_STAGE_LABEL.inbound} column`}>
          <header className={s.columnHead}>
            <h3>
              {DEAL_STAGE_LABEL.inbound} <span className="num">{matches.length}</span>
            </h3>
          </header>
          {matches.length > 0 ? (
            <ul className={s.cardList}>
              {matches.map(({ listing, fit }) => (
                <li key={listing.workspaceId} className={s.card}>
                  <div>
                    <span className={s.cardName}>{listing.name}</span>
                    <p className={s.cardMeta}>{[COMPANY_STAGE_LABEL[listing.stage], listing.country].filter(Boolean).join(" · ")}</p>
                  </div>
                  <div className={s.facts}>
                    <Pill tone="accent">
                      Fit <span className="num">{fit.score}</span>
                    </Pill>
                    {listing.roundSize !== null ? (
                      <Pill>
                        <span className="num">{money(listing.roundSize, listing.currency)}</span>
                      </Pill>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className={s.columnEmpty}>Startups you add from Sourcing start here.</p>
          )}
        </section>
        {EMPTY_COLUMNS.map((stage) => (
          <section key={stage} className={s.column} aria-label={`${DEAL_STAGE_LABEL[stage]} column`}>
            <header className={s.columnHead}>
              <h3>
                {DEAL_STAGE_LABEL[stage]} <span className="num">0</span>
              </h3>
            </header>
            <p className={s.columnEmpty}>Move deals here as diligence moves.</p>
          </section>
        ))}
      </div>
    </div>
  );
}

/**
 * Paywall for the deal pipeline, diligence and memos. Previews the board with the investor's
 * own thesis and the Sourcing matches their plan shows.
 */
export async function PortfolioWall({ ctx, title, description }: { ctx: WorkspaceContext; title: string; description: string }) {
  const data = await loadSourcing(ctx);
  const matches = data.matches.slice(0, ctx.access.limits.sourcingResults);
  return <SoftWall ctx={ctx} feature="portfolio" title={title} description={description} preview={<WallPreview thesis={data.thesis} matches={matches} />} />;
}
