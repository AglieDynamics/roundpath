import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { CloseOfferButton, InviteForm } from "@/components/lp/CoinvestForms";
import { ComplianceNote } from "@/components/lp/ComplianceNote";
import s from "@/components/lp/lp.module.css";
import { OFFER_TONE } from "@/components/lp/tones";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { Kpis, PageHeader, Pill, Stack, type Tone } from "@/components/ui/Layout";
import { ReadOnlyBanner } from "@/components/ui/SoftWall";
import { EmptyState, PageSkeleton } from "@/components/ui/States";
import ui from "@/components/ui/ui.module.css";
import { canView } from "@/lib/entitlements";
import { DASH, date, dateTime, isoDate, money, moneyExact, percent } from "@/lib/format";
import { findOffer, listInvitees } from "@/lib/lp/coinvest";
import { canEditLps, listLps } from "@/lib/lp/lps";
import { COINVEST_NOTE, INVITEE_RESPONSE_LABEL, OFFER_STATE_LABEL, inviteeResponse, offerState, type InviteeResponse } from "@/lib/lp/rules";
import { requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "Co-invest offer" };

const RESPONSE_TONE: Record<InviteeResponse, Tone> = { committed: "ok", declined: "danger", viewed: "accent", not_opened: "neutral" };

async function Offer({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "investor" || !canView(ctx.access, "lp_reporting") || !z.uuid().safeParse(id).success) notFound();
  const workspaceId = ctx.workspace.id;
  const now = new Date();
  const offer = await findOffer(workspaceId, id);
  if (!offer) notFound();
  const [invitees, lps] = await Promise.all([listInvitees(workspaceId, offer.id), listLps(workspaceId, now)]);
  const state = offerState(offer, isoDate(now));
  const canEdit = canEditLps(ctx);
  const invitedEmails = new Set(invitees.map((i) => i.email.toLowerCase()));
  const notInvited = lps.filter((lp) => !invitedEmails.has(lp.email.toLowerCase())).map((lp) => ({ id: lp.id, name: lp.name, email: lp.email }));
  const committed = invitees.filter((i) => i.respondedAt && !i.declined);
  const m = (value: number | null) => money(value, offer.currency);

  return (
    <>
      <Link href={`/w/${slug}/portfolio/coinvest`} className={hs.back}>
        <span aria-hidden="true">←</span> Co-invest
      </Link>
      <Stack>
        <PageHeader
          title={offer.title}
          description={
            <>
              <Link href={`/w/${slug}/portfolio/deals/${offer.dealId}`}>{offer.dealName}</Link> · {offer.currency}
              {offer.deadline ? ` · responses until ${date(offer.deadline)}` : ""}{" "}
              <Pill tone={OFFER_TONE[state]}>{OFFER_STATE_LABEL[state]}</Pill>
            </>
          }
          actions={offer.closedAt ? null : <CloseOfferButton slug={slug} offerId={offer.id} disabled={!canEdit} />}
        />
        <ReadOnlyBanner ctx={ctx} feature="lp_reporting" />
        <Kpis
          items={[
            { label: "Soft-committed", value: m(offer.softTotal) },
            {
              label: offer.allocation ? `of ${m(offer.allocation)} allocation` : "Allocation",
              value: offer.allocation ? percent(offer.softTotal / offer.allocation, { ratio: true, digits: 0 }) : DASH,
            },
            { label: "Minimum ticket", value: m(offer.minimumTicket) },
            { label: "Responses", value: `${offer.responded} of ${offer.invited}` },
          ]}
        />
        <ComplianceNote>{COINVEST_NOTE}</ComplianceNote>

        <section className={hs.section} aria-labelledby="summary-title">
          <div className={hs.sectionHead}>
            <h2 id="summary-title">What invitees see</h2>
          </div>
          <div className={s.paper}>
            <p className={s.summary}>{offer.summary}</p>
          </div>
        </section>

        <section className={hs.section} aria-labelledby="responses-title">
          <div className={hs.sectionHead}>
            <div>
              <h2 id="responses-title">Responses</h2>
              <p>
                {committed.length} soft {committed.length === 1 ? "commitment" : "commitments"} totalling {moneyExact(offer.softTotal, offer.currency)}.
              </p>
            </div>
          </div>
          {invitees.length === 0 ? (
            <EmptyState title="No one invited yet">Invite LPs or other co-investors below. Each gets a personal link; no account needed.</EmptyState>
          ) : (
            <div className={ui.tableWrap}>
              <table className={ui.table}>
                <caption className="visually-hidden">Responses to {offer.title}</caption>
                <thead>
                  <tr>
                    <th scope="col">Invitee</th>
                    <th scope="col">Response</th>
                    <th scope="col" className={ui.num}>
                      Soft commitment
                    </th>
                    <th scope="col">Activity</th>
                  </tr>
                </thead>
                <tbody>
                  {invitees.map((i) => {
                    const response = inviteeResponse(i);
                    return (
                      <tr key={i.id}>
                        <td>
                          <div className={hs.cellMain}>
                            {i.lpId ? <Link href={`/w/${slug}/portfolio/lps/${i.lpId}`}>{i.name}</Link> : <b>{i.name}</b>}
                            <span className={hs.sub}>
                              {i.email}
                              {i.lpId ? " · LP" : ""}
                            </span>
                          </div>
                        </td>
                        <td>
                          <div className={hs.stackCell}>
                            <Pill tone={RESPONSE_TONE[response]}>{INVITEE_RESPONSE_LABEL[response]}</Pill>
                            {i.softNote ? <span className={hs.sub}>“{i.softNote}”</span> : null}
                          </div>
                        </td>
                        <td className={ui.num}>{i.softAmount != null && !i.declined ? moneyExact(i.softAmount, offer.currency) : DASH}</td>
                        <td className={hs.sub}>
                          {i.respondedAt
                            ? `Responded ${dateTime(i.respondedAt)}`
                            : i.viewedAt
                              ? `Opened ${dateTime(i.viewedAt)}`
                              : `Invited ${dateTime(i.createdAt)}`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {state === "open" ? (
          <section className={hs.section} aria-labelledby="invite-title">
            <div className={hs.sectionHead}>
              <div>
                <h2 id="invite-title">Invite people</h2>
                <p>Each person gets an email with their own link to the summary and a form for a soft commitment or a decline.</p>
              </div>
            </div>
            <InviteForm slug={slug} offerId={offer.id} lps={notInvited} disabled={!canEdit} />
          </section>
        ) : null}
      </Stack>
    </>
  );
}

export default function OfferPage({ params }: PageProps<"/w/[slug]/portfolio/coinvest/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <Offer params={params} />
    </Suspense>
  );
}
