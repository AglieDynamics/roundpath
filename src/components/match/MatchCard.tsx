import Link from "next/link";
import { AddToPipelineButton, SelectInvestor } from "@/components/site/Pipeline";
import { InvestorAvatar } from "@/components/site/InvestorAvatar";
import { WebsiteLink } from "@/components/directory/WebsiteLink";
import { SaveButton } from "@/components/shortlist/SaveButton";
import { typeAndLocation, type DirectoryInvestor } from "@/lib/directory/types";
import { COMPONENT_LABEL, reasonPills, signedPoints, type ScoredInvestor } from "@/lib/match/score";
import { ScoreBar, ScoreRing } from "./ScoreGraphics";
import s from "./match.module.css";

export function MatchCard({
  match,
  rank,
  saved,
  signInHref,
  pipeline,
}: {
  match: ScoredInvestor<DirectoryInvestor>;
  rank: number;
  saved: boolean;
  signInHref: string | null;
  /** Show selection and "Add to pipeline" (signed in with a founder workspace). */
  pipeline: boolean;
}) {
  const { investor, score, parts } = match;
  const { fits, gaps, evidence } = reasonPills(parts);
  return (
    <li className={s.card}>
      <ScoreRing score={score} />
      <div className={s.cardHead}>
        <h3 className={s.cardTitle}>
          <span className={`${s.rank} num`}>{rank}</span>
          <InvestorAvatar name={investor.name} faviconUrl={investor.faviconUrl} size="small" />
          <Link href={`/directory/${investor.id}`}>{investor.name}</Link>
        </h3>
        <p className={s.meta}>{typeAndLocation(investor)}</p>
      </div>
      <div className={s.cardActions}>
        {pipeline ? <SelectInvestor investorId={investor.id} investorName={investor.name} /> : null}
        <SaveButton investorId={investor.id} investorName={investor.name} saved={saved} signInHref={signInHref} />
        {pipeline ? <AddToPipelineButton investorId={investor.id} investorName={investor.name} /> : null}
        {investor.website ? <WebsiteLink href={investor.website} investorName={investor.name} /> : null}
      </div>
      <ScoreBar parts={parts} />
      {fits.length + evidence.length + gaps.length > 0 ? (
        <ul className={s.pills} aria-label="Why this score">
          {fits.map((f) => (
            <li key={`fit-${f}`} className={s.fit}>
              {f}
            </li>
          ))}
          {evidence.map((e) => (
            <li key={`evidence-${e.component}`} className={e.points < 0 ? s.signalLow : s.signal}>
              <span className="visually-hidden">{COMPONENT_LABEL[e.component]}: </span>
              {e.label}
              <span className={`${s.signalPoints} num`}>
                {signedPoints(e.points)}
                <span className="visually-hidden"> points</span>
              </span>
            </li>
          ))}
          {gaps.map((g) => (
            <li key={`gap-${g}`} className={s.gap}>
              <span className="visually-hidden">Gap: </span>
              {g}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}
