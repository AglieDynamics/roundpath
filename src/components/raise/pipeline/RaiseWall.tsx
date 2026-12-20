import { SoftWall } from "@/components/ui/SoftWall";
import { money } from "@/lib/format";
import { loadWallPreview, type WallPreviewData } from "@/lib/raise/wall";
import type { WorkspaceContext } from "@/lib/session";
import { COMPANY_STAGE_LABEL, RAISE_STAGE_LABEL } from "@/lib/taxonomy";
import s from "./pipeline.module.css";

const EMPTY_COLUMNS = ["intro_requested", "deck_sent", "meeting"] as const;

function WallPreview({ data }: { data: WallPreviewData }) {
  const { round, profile, shortlist, shortlistTotal } = data;
  const title = round?.name ?? (profile ? `${COMPANY_STAGE_LABEL[profile.stage]} round` : "Your round");
  const details = profile
    ? [
        COMPANY_STAGE_LABEL[profile.stage],
        profile.sectors.slice(0, 3).join(", "),
        profile.roundSizeUsd !== null ? `${money(profile.roundSizeUsd, "USD")} raise` : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "Run Match to set the stage, sectors and size of your round.";

  return (
    <div className={s.formStack}>
      <div className={s.round}>
        <div className={s.roundTop}>
          <div>
            <h3>{title}</h3>
            <p>{details}</p>
          </div>
        </div>
        {round?.targetAmount != null ? (
          <div className={s.figures}>
            <b className="num">{money(round.targetAmount, round.currency)}</b>
            <span>target</span>
          </div>
        ) : null}
      </div>
      <div className={s.previewBoard}>
        <section className={s.column} aria-label={`${RAISE_STAGE_LABEL.target} column`}>
          <header className={s.columnHead}>
            <h3>
              {RAISE_STAGE_LABEL.target} <span className="num">{shortlistTotal}</span>
            </h3>
          </header>
          {shortlist.length > 0 ? (
            <ul className={s.cardList}>
              {shortlist.map((i) => (
                <li key={i.investorId} className={s.card}>
                  <div>
                    <span className={s.cardName}>{i.name}</span>
                    <p className={s.cardMeta}>{[i.type, i.location].filter(Boolean).join(" · ")}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className={s.columnEmpty}>Investors you save in Match start here.</p>
          )}
        </section>
        {EMPTY_COLUMNS.map((stage) => (
          <section key={stage} className={s.column} aria-label={`${RAISE_STAGE_LABEL[stage]} column`}>
            <header className={s.columnHead}>
              <h3>
                {RAISE_STAGE_LABEL[stage]} <span className="num">0</span>
              </h3>
            </header>
            <p className={s.columnEmpty}>Move investors here as the conversation moves.</p>
          </section>
        ))}
      </div>
    </div>
  );
}

/** Paywall for Raise CRM pages, previewing the board with the founder's own shortlist and round. */
export async function RaiseWall({ ctx, title, description }: { ctx: WorkspaceContext; title: string; description: string }) {
  const data = await loadWallPreview(ctx);
  return <SoftWall ctx={ctx} feature="raise_crm" title={title} description={description} preview={<WallPreview data={data} />} />;
}
