import { DIMENSION_IDS, DIMENSIONS, stageWeights, type InputStage } from "@/lib/evaluate/engine";
import { percent } from "@/lib/format";
import { COMPANY_STAGE_LABEL } from "@/lib/taxonomy";
import s from "./evaluate.module.css";

/** The soft-wall preview for Pro: what a Pro scorecard weighs for this company's own stage. */
export function ProPreview({ company, stage }: { company: string; stage: InputStage }) {
  const weights = stageWeights(stage, []);
  return (
    <section className={s.section} aria-label={`Pro scorecard for ${company}`}>
      <h2>
        {company}: what Pro scores at {COMPANY_STAGE_LABEL[stage]}
      </h2>
      <div className={s.tableWrap}>
        <table className={s.table}>
          <thead>
            <tr>
              <th scope="col">Dimension</th>
              <th scope="col" className={s.right}>
                Weight at your stage
              </th>
              <th scope="col">In Pro</th>
            </tr>
          </thead>
          <tbody>
            {DIMENSION_IDS.map((d) => (
              <tr key={d}>
                <td>
                  {d} {DIMENSIONS[d].name}
                </td>
                <td className={s.right}>{percent(weights[d], { ratio: true, digits: 0 })}</td>
                <td className={s.small}>{DIMENSIONS[d].criteria.length} sub-scores, each cited to file and page</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
