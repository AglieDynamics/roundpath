import Link from "next/link";
import type { ReactNode } from "react";
import { InvestorAvatar } from "@/components/site/InvestorAvatar";
import { PageBand } from "@/components/site/PageBand";
import { SaveButton } from "@/components/shortlist/SaveButton";
import site from "@/components/site/site.module.css";
import { ButtonLink } from "@/components/ui/Button";
import { Kpis } from "@/components/ui/Layout";
import { Alert } from "@/components/ui/States";
import type { InvestorProfile } from "@/lib/directory/investors";
import { displayHost, stageLabels } from "@/lib/directory/types";
import { date, integer, money } from "@/lib/format";
import { ACTIVITY_STATS, bandText, type ActivityStat, type InvestorActivity } from "@/lib/outcomes/bands";
import { MIN_EVIDENCE_OUTCOMES, MIN_EVIDENCE_PARTIES } from "@/lib/outcomes/model";
import { WebsiteLink } from "./WebsiteLink";
import s from "./directory.module.css";

function yesNo(value: boolean | null): string | null {
  return value == null ? null : value ? "Yes" : "No";
}

function chequeRange(investor: InvestorProfile): string | null {
  const { chequeMinUsd: min, chequeMaxUsd: max } = investor;
  if (!min) return null;
  return !max || max === min ? money(min, "USD") : `${money(min, "USD")} to ${money(max, "USD")}`;
}

const ACTIVITY_LABEL: Record<ActivityStat, string> = {
  intros: "Intros",
  replies: "Replies",
  meetings: "Meetings",
  passes: "Passes",
  investments: "Investments",
};

/** The figures that may be shown, as bands; a figure below the evidence threshold is left out. */
function activityItems(activity: InvestorActivity): { label: string; value: string }[] {
  return ACTIVITY_STATS.flatMap((stat) => {
    const band = activity[stat];
    return band ? [{ label: ACTIVITY_LABEL[stat], value: bandText(band) }] : [];
  });
}

function latestFund(investor: InvestorProfile): string | null {
  if (!investor.fundSizeText && !investor.fundYear) return null;
  return [investor.fundSizeText, investor.fundYear ? `(${investor.fundYear})` : null].filter(Boolean).join(" ");
}

/**
 * Every field the directory holds for one investor (empty fields are left out), and the
 * outcomes recorded on RoundPath, as bands, once they may be shown.
 */
export function InvestorProfileView({
  investor,
  activity,
  saved,
  signInHref,
}: {
  investor: InvestorProfile;
  activity: InvestorActivity | null;
  saved: boolean;
  signInHref: string | null;
}) {
  const range = chequeRange(investor);
  const facts: [string, ReactNode][] = [
    ["Type", investor.type],
    ["Stages", stageLabels(investor.stageCodes).join(", ")],
    ["Sectors", [...investor.sectors, investor.generalist ? "Generalist" : ""].filter(Boolean).join(", ")],
    ["Stated focus", investor.sectorFocusText],
    ["Invests in", investor.investmentGeography],
    [
      "Cheque size",
      // Some source lists cut the cheque text short ("$100k-$7…"); the parsed range fills in.
      investor.chequeText?.endsWith("…") && range ? `${range} (USD)` : (investor.chequeText ?? range),
    ],
    ["Leads deals", yesNo(investor.canLead)],
    ["Latest fund", latestFund(investor)],
    ["Investments", investor.investmentCount ? <span className="num">{integer(investor.investmentCount)}</span> : null],
    ["Currently investing", yesNo(investor.investingNow)],
    ["Location", investor.location],
    ["Country", investor.country],
    ["Region", investor.region],
    [
      "Website",
      investor.website ? (
        <a href={investor.website} target="_blank" rel="noopener noreferrer">
          {displayHost(investor.website)}
          <span className="visually-hidden"> (opens in a new tab)</span>
        </a>
      ) : null,
    ],
    [
      "LinkedIn",
      investor.linkedinUrl ? (
        <a href={investor.linkedinUrl} target="_blank" rel="noopener noreferrer">
          Company page<span className="visually-hidden"> (opens in a new tab)</span>
        </a>
      ) : null,
    ],
    ["Sources", `${integer(investor.sourceListCount)} source ${investor.sourceListCount === 1 ? "list" : "lists"}`],
    ["Directory ID", investor.id],
    ["Last updated", date(investor.updatedAt)],
  ];
  const shown = facts.filter(([, value]) => value != null && value !== "");

  return (
    <>
      <PageBand kicker={investor.type} title={investor.name}>
        {investor.location ?? investor.region ?? undefined}
      </PageBand>
      <div className={`wrap ${site.main}`}>
        <div className={s.profile}>
          <div className={s.profileMain}>
            <Link href="/directory" className={s.backLink}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M15 18l-6-6 6-6" />
              </svg>
              Directory
            </Link>
            {investor.inactive ? (
              <Alert tone="warn" title="Confirmed inactive">
                This investor is no longer making new investments, so Match leaves it out.
              </Alert>
            ) : null}
            <div className={s.profileLead}>
              <InvestorAvatar name={investor.name} faviconUrl={investor.faviconUrl} size="large" />
              {investor.description ? <p className={s.profileDescription}>{investor.description}</p> : null}
            </div>
            <dl className={s.facts}>
              {shown.map(([label, value]) => (
                <div key={label} className={s.factRow}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            {investor.profileChecked ? <p className={s.note}>Profile checked against the firm’s own website.</p> : null}
            {investor.nameTruncated ? <p className={s.note}>The name was cut off in its source list.</p> : null}
          </div>

          <aside className={s.aside} aria-label="Actions">
            <h2>Keep track</h2>
            <div className={s.asideActions}>
              <SaveButton investorId={investor.id} investorName={investor.name} saved={saved} signInHref={signInHref} />
              {investor.website ? <WebsiteLink href={investor.website} investorName={investor.name} /> : null}
            </div>
            <p className={s.note}>
              Save investors to your shortlist to track status and notes, then add them to your round pipeline.
            </p>
            <ButtonLink href="/match" variant="secondary" size="small">
              See how it fits your round
            </ButtonLink>
            {activity ? (
              <>
                <h2>On RoundPath</h2>
                <Kpis items={activityItems(activity)} />
                <p className={s.note}>
                  Ranges, not exact counts, updated once a day. A figure shows once at least {integer(MIN_EVIDENCE_OUTCOMES)}{" "}
                  outcomes from at least {integer(MIN_EVIDENCE_PARTIES)} different founders on paid plans stand behind it. Counts
                  only, never names or messages.
                </p>
              </>
            ) : null}
          </aside>
        </div>
      </div>
    </>
  );
}
