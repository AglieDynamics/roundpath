import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ComplianceNote } from "@/components/lp/ComplianceNote";
import { PublicFrame, PublicFrameSkeleton } from "@/components/lp/PublicFrame";
import { SoftCommitForm } from "@/components/lp/SoftCommitForm";
import s from "@/components/lp/lp.module.css";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { DASH, date, dateTime, isoDate, moneyExact } from "@/lib/format";
import { clientIp } from "@/lib/http";
import { findPublicInvitee, recordFirstView, type PublicInvitee } from "@/lib/lp/coinvest";
import { COINVEST_NOTE, offerState } from "@/lib/lp/rules";

export const metadata: Metadata = {
  title: "Co-invest offer",
  robots: { index: false, follow: false },
  // The slug is the capability: never send it to other sites.
  referrer: "no-referrer",
};

function responseLine(invitee: PublicInvitee): string | null {
  if (!invitee.respondedAt) return null;
  return invitee.declined
    ? `You declined on ${dateTime(invitee.respondedAt)}.`
    : `You soft-committed ${moneyExact(invitee.softAmount, invitee.offer.currency)} on ${dateTime(invitee.respondedAt)}.`;
}

async function OfferLink({ params }: { params: Promise<{ slug: string }> }) {
  const [{ slug }, requestHeaders] = await Promise.all([params, headers()]);
  const invitee = await findPublicInvitee(slug);
  if (!invitee) notFound();
  const { offer } = invitee;
  const state = invitee.managerAccepts ? offerState(offer, isoDate(new Date())) : "closed";
  const response = responseLine(invitee);

  if (state !== "open") {
    return (
      <PublicFrame manager={invitee.managerName}>
        <h1>This offer has closed</h1>
        <p className={s.lead}>
          {invitee.managerName} is no longer collecting responses to {offer.title}
          {state === "past_deadline" && offer.deadline ? `: the deadline was ${date(offer.deadline)}` : ""}.
          {response ? ` ${response}` : ""} Contact them directly with any questions.
        </p>
      </PublicFrame>
    );
  }

  await recordFirstView(invitee, { ip: clientIp(requestHeaders), userAgent: requestHeaders.get("user-agent") });

  return (
    <PublicFrame manager={invitee.managerName}>
      <div>
        <h1>{offer.title}</h1>
        <p className={s.lead}>
          {invitee.managerName} invites you, {invitee.name}, to co-invest in {offer.dealName}.
        </p>
      </div>
      <dl className={hs.facts}>
        <div>
          <dt>Allocation</dt>
          <dd>{offer.allocation != null ? moneyExact(offer.allocation, offer.currency) : DASH}</dd>
        </div>
        <div>
          <dt>Minimum ticket</dt>
          <dd>{offer.minimumTicket != null ? moneyExact(offer.minimumTicket, offer.currency) : DASH}</dd>
        </div>
        <div>
          <dt>Respond by</dt>
          <dd>{offer.deadline ? date(offer.deadline) : DASH}</dd>
        </div>
      </dl>
      <p className={s.summary}>{offer.summary}</p>
      <ComplianceNote>{COINVEST_NOTE}</ComplianceNote>
      {response ? <p className={hs.sub}>{response} You can change your response until the offer closes.</p> : null}
      <SoftCommitForm
        slug={slug}
        currency={offer.currency}
        minimumTicket={offer.minimumTicket}
        current={invitee.respondedAt ? { declined: invitee.declined, amount: invitee.softAmount, note: invitee.softNote } : null}
      />
    </PublicFrame>
  );
}

export default function OfferLinkPage({ params }: PageProps<"/c/[slug]">) {
  return (
    <Suspense fallback={<PublicFrameSkeleton />}>
      <OfferLink params={params} />
    </Suspense>
  );
}
