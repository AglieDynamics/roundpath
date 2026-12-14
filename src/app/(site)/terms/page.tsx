import type { Metadata } from "next";
import Link from "next/link";
import { Entries, LegalDocument, Summary, type LegalSection } from "@/components/site/LegalDocument";
import { PRO_INCLUDED_PER_MONTH } from "@/lib/evaluate/tiers";
import { money } from "@/lib/format";
import { LEGAL_ENTITY } from "@/lib/legal";
import { ANNUAL_MONTHS_CHARGED, PREMIUM_REVIEW_PRICES, READ_ONLY_DAYS_AFTER_DOWNGRADE, TRIAL_DAYS } from "@/lib/plans";
import { LATE_REFUND_SHARE, promiseBusinessDays, REREVIEW_WINDOW_DAYS } from "@/lib/review/rules";
import { GATES } from "@/lib/taxonomy";

export const metadata: Metadata = {
  title: "Terms",
  description: "The terms for using RoundPath: what it is and isn’t, plans and payment, Premium evaluations, your content and acceptable use.",
};

const entity = LEGAL_ENTITY;
const mail = <a href={`mailto:${entity.email}`}>{entity.email}</a>;
const latePercent = Math.round(LATE_REFUND_SHARE * 100);

const SECTIONS: readonly LegalSection[] = [
  {
    id: "agreement",
    title: "These terms",
    body: (
      <>
        <p>
          These terms are the agreement between you and {entity.name} (“RoundPath”, “we”) for using roundpath.tech, its
          apps and its API. By creating an account or using a workspace, you accept them. If you accept for a company, you
          confirm you may bind it.
        </p>
        <p>
          RoundPath is built for businesses and professional investors. You confirm that you use it for your trade,
          business or profession, not as a consumer.
        </p>
      </>
    ),
  },
  {
    id: "not-advice",
    title: "What RoundPath is, and isn’t",
    body: (
      <>
        <Summary>
          <p>
            RoundPath sells software and evaluation reports. It does not advise on investments, arrange deals or hold
            money.
          </p>
        </Summary>
        <ul>
          <li>No recommendation to invest, and no fee linked to a deal closing.</li>
          <li>
            We don’t form funds or SPVs, run KYC, or move or hold money. Co-invest commitments, capital calls and
            distributions in RoundPath are records only.
          </li>
          <li>
            An evaluation is an opinion on the material provided, not investment advice and not a valuation for accounting
            or tax. Match scores rank fit; they are not a recommendation.
          </li>
          <li>
            The investor directory is compiled from public sources and can be out of date. Check what matters before you
            rely on it.
          </li>
        </ul>
        <p>Every investment decision, and compliance with the rules that apply to your raise or fund, stays with you.</p>
      </>
    ),
  },
  {
    id: "accounts",
    title: "Accounts and workspaces",
    body: (
      <ul>
        <li>You must be 18 or older and give accurate details. Keep your password safe; we recommend two-factor sign-in.</li>
        <li>
          A workspace belongs to the organisation that runs it. Its owners manage members, roles and billing, and answer
          for what members do in it.
        </li>
        <li>Tell us at {mail} straight away if you think someone used your account without permission.</li>
      </ul>
    ),
  },
  {
    id: "plans",
    title: "Plans, trials and payment",
    body: (
      <ul>
        <li>
          The Free plan costs nothing. Paid plans and their prices are on the <Link href="/#pricing">pricing page</Link>, in
          euros excluding VAT; Stripe adds VAT where it applies. An annual plan costs {ANNUAL_MONTHS_CHARGED} months’ price.
        </li>
        <li>
          Paid plans are billed in advance by Stripe and renew each month or year until cancelled. Cancel at any time in
          Settings, Billing: the plan runs to the end of the period you paid for, and part periods aren’t refunded.
        </li>
        <li>
          Each workspace can try Founder Pro or Investor Pro once, free for {TRIAL_DAYS} days, without a card. Nothing is
          charged when the trial ends.
        </li>
        <li>
          When a trial or paid plan ends, the workspace stays readable and exportable for {READ_ONLY_DAYS_AFTER_DOWNGRADE}{" "}
          days, without changes. After that the paid features lock; your data stays until you delete it.
        </li>
        <li>If a payment fails, Stripe tries again and the workspace shows it as past due until it is paid.</li>
        <li>We tell workspace owners at least 30 days before a price change takes effect at their next renewal.</li>
      </ul>
    ),
  },
  {
    id: "premium",
    title: "Premium evaluations",
    body: (
      <>
        <p>
          Snapshot evaluations are free, and Founder Pro includes {PRO_INCLUDED_PER_MONTH} Pro evaluation a month. Premium is
          bought per order, on any plan, by card when you order. It is priced by company stage, excluding VAT:
        </p>
        <Entries items={PREMIUM_REVIEW_PRICES.map((p) => ({ name: p.stage, text: money(p.price) }))} />
        <ul>
          <li>
            Named RoundPath reviewers check and sign the report through {GATES.length} gates. It is released within{" "}
            {promiseBusinessDays("seed")} business days of complete material, {promiseBusinessDays("series_a")} at Series A
            and later. The clock pauses while a reviewer waits for your answer.
          </li>
          <li>Withdraw before the first gate is signed for a full refund, or after it for 50%.</li>
          <li>If we release the report after its promised date, we refund {latePercent}% of the price.</li>
          <li>
            One free re-review within {REREVIEW_WINDOW_DAYS} days of release, for the same company and stage, once you have
            fixed the gaps the report named.
          </li>
          <li>Refunds go back to the card you paid with. Paying never changes a score.</li>
        </ul>
      </>
    ),
  },
  {
    id: "content",
    title: "Your content",
    body: (
      <ul>
        <li>
          What you upload and record stays yours. You give us the rights we need to store it, process it for the features you
          use and show it to the people you choose.
        </li>
        <li>We never use private uploads to train AI models, and never publish or sell your deck, data or evaluation.</li>
        <li>
          You confirm you may upload what you upload, and that you have a legal basis for the personal data about other
          people that you put into RoundPath, and have told them what they need to know.
        </li>
      </ul>
    ),
  },
  {
    id: "data-processing",
    title: "Data processing",
    body: (
      <>
        <p>
          For personal data you put into a workspace about other people, your organisation is the controller and RoundPath
          is its processor. These terms are our data processing agreement under Art. 28 GDPR:
        </p>
        <ul>
          <li>We process that data only to provide RoundPath, following your instructions given through the app and its settings.</li>
          <li>Everyone at RoundPath who can access it is bound to confidentiality.</li>
          <li>
            We protect it as the <Link href="/privacy#security">privacy policy</Link> describes, and use the sub-processors it
            lists. We email workspace owners 30 days before adding one; if you object, you may end your plan.
          </li>
          <li>We help you answer requests from the people concerned, and tell you without undue delay about a breach that affects your data.</li>
          <li>When you delete a workspace, its data is deleted. Export what you need first.</li>
          <li>On request we give you the information you need to check that we keep to this section.</li>
        </ul>
        <p>
          If you need a signed copy, write to <a href={`mailto:${entity.privacyEmail}`}>{entity.privacyEmail}</a>.
        </p>
      </>
    ),
  },
  {
    id: "acceptable-use",
    title: "Acceptable use",
    body: (
      <>
        <p>Don’t use RoundPath to:</p>
        <ul>
          <li>break the law, including securities, privacy and anti-spam law, or offer securities to the public;</li>
          <li>upload material you have no right to share, or malware;</li>
          <li>send investors unsolicited bulk messages;</li>
          <li>scrape, copy or resell the investor directory, or get around plan limits or the API rate limit;</li>
          <li>access other people’s workspaces, or test our security without our written permission;</li>
          <li>change a signed report and present it as RoundPath’s, or misstate what a report says.</li>
        </ul>
        <p>We may suspend access that breaks these rules. Where we can, we warn you first and give you time to fix it.</p>
      </>
    ),
  },
  {
    id: "availability",
    title: "Availability and changes",
    body: (
      <p>
        We work to keep RoundPath available and announce planned maintenance where we can. We improve the service over time
        and may change or remove features; we tell workspace owners in good time before removing one they pay for.
      </p>
    ),
  },
  {
    id: "ending",
    title: "Ending your use",
    body: (
      <ul>
        <li>
          You can delete a workspace in its settings, or your account on your <Link href="/account">account page</Link>, at
          any time. Deleting a workspace ends its subscription straight away, without a refund for the rest of the period.
        </li>
        <li>We may end these terms with 30 days’ notice, or straight away for a serious breach.</li>
        <li>
          After the end, data is deleted as the <Link href="/privacy#retention">privacy policy</Link> describes.
        </li>
      </ul>
    ),
  },
  {
    id: "liability",
    title: "Liability",
    body: (
      <ul>
        <li>
          We are liable without limit for intent and gross negligence, for injury to life, body or health, and where the law
          does not allow a limit.
        </li>
        <li>
          For simple negligence we are liable only for breach of an essential duty of these terms, limited to the damage
          typical and foreseeable for this kind of contract, and in total to the fees you paid in the 12 months before the
          claim.
        </li>
        <li>We are not liable for investment decisions, or for the outcome of a raise or a deal.</li>
      </ul>
    ),
  },
  {
    id: "changes",
    title: "Changes to these terms",
    body: (
      <p>
        We email workspace owners at least 30 days before a change takes effect. If you don’t agree, you can end your plan
        before then; using RoundPath after that date means you accept the new terms.
      </p>
    ),
  },
  {
    id: "law",
    title: "Law and disputes",
    body: (
      <p>
        These terms are governed by {entity.governingLaw}, excluding the UN Convention on Contracts for the International Sale
        of Goods. Disputes are heard by {entity.courts}. Questions about these terms go to {mail}.
      </p>
    ),
  },
];

export default function TermsPage() {
  return (
    <LegalDocument
      title="Terms"
      intro="How RoundPath works as a service, what you pay and what we promise."
      current="/terms"
      sections={SECTIONS}
    />
  );
}
