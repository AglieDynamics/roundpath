import Link from "next/link";
import { InvestorAvatar } from "@/components/site/InvestorAvatar";
import { SaveButton } from "@/components/shortlist/SaveButton";
import { stageLabels, typeAndLocation, type DirectoryInvestor } from "@/lib/directory/types";
import { integer } from "@/lib/format";
import { WebsiteLink } from "./WebsiteLink";
import s from "./directory.module.css";

const MAX_STAGE_TAGS = 4;
const MAX_SECTOR_TAGS = 3;

function keyFacts(investor: DirectoryInvestor): string {
  const fund = investor.fundSizeText ? `Fund ${investor.fundSizeText}${investor.fundYear ? ` (${investor.fundYear})` : ""}` : "";
  return [
    investor.chequeText ? `Cheque ${investor.chequeText}` : "",
    fund,
    investor.investmentCount ? `${integer(investor.investmentCount)} ${investor.investmentCount === 1 ? "investment" : "investments"}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function InvestorCard({
  investor,
  saved,
  signInHref,
}: {
  investor: DirectoryInvestor;
  saved: boolean;
  signInHref: string | null;
}) {
  const stages = stageLabels(investor.stageCodes).slice(0, MAX_STAGE_TAGS);
  const sectors = investor.sectors.slice(0, MAX_SECTOR_TAGS);
  const facts = keyFacts(investor);
  return (
    <li className={s.card}>
      <div className={s.cardTop}>
        <InvestorAvatar name={investor.name} faviconUrl={investor.faviconUrl} />
        <div>
          <h3 className={s.cardTitle}>
            <Link href={`/directory/${investor.id}`}>{investor.name}</Link>
          </h3>
          <p className={s.meta}>{typeAndLocation(investor)}</p>
        </div>
      </div>
      {stages.length + sectors.length > 0 || investor.generalist ? (
        <ul className={s.tags} aria-label="Stages and sectors">
          {stages.map((stage) => (
            <li key={stage} className={s.stageTag}>
              {stage}
            </li>
          ))}
          {sectors.map((sector) => (
            <li key={sector}>{sector}</li>
          ))}
          {investor.generalist ? <li>Generalist</li> : null}
        </ul>
      ) : null}
      {facts ? <p className={s.meta}>{facts}</p> : null}
      {investor.description ? <p className={s.description}>{investor.description}</p> : null}
      <div className={s.cardActions}>
        <SaveButton investorId={investor.id} investorName={investor.name} saved={saved} signInHref={signInHref} />
        {investor.website ? <WebsiteLink href={investor.website} investorName={investor.name} /> : null}
      </div>
    </li>
  );
}
