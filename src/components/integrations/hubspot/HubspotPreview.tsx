import { Pill } from "@/components/ui/Layout";
import { integer } from "@/lib/format";
import { DEAL_STAGE_LABEL, DEAL_STAGES, type DealStage } from "@/lib/taxonomy";
import s from "./hubspot.module.css";

/** Soft-wall preview: the workspace's own pipeline, stage by stage, as it would land in HubSpot. */
export function HubspotPreview({ dealsByStage }: { dealsByStage: Record<DealStage, number> }) {
  return (
    <ul className={s.preview}>
      {DEAL_STAGES.map((stage) => {
        const n = dealsByStage[stage];
        return (
          <li key={stage}>
            <span className={s.previewStage}>
              {DEAL_STAGE_LABEL[stage]}
              <span className={`${s.previewCount} num`}>
                {integer(n)} deal{n === 1 ? "" : "s"}
              </span>
            </span>
            <span className={s.previewTarget}>
              <span aria-hidden="true">→</span>
              <Pill>HubSpot stage you pick</Pill>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
