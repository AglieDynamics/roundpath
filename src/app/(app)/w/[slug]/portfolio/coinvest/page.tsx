import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ComplianceNote } from "@/components/lp/ComplianceNote";
import { LpWall } from "@/components/lp/LpWall";
import { OFFER_TONE } from "@/components/lp/tones";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader, Pill, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner } from "@/components/ui/SoftWall";
import { EmptyState, PageSkeleton } from "@/components/ui/States";
import ui from "@/components/ui/ui.module.css";
import { canView } from "@/lib/entitlements";
import { DASH, date, isoDate, money, percent } from "@/lib/format";
import { listOffers } from "@/lib/lp/coinvest";
import { canEditLps } from "@/lib/lp/lps";
import { loadLpPreview } from "@/lib/lp/preview";
import { COINVEST_NOTE, OFFER_STATE_LABEL, offerState } from "@/lib/lp/rules";
import { loadHoldingsPreview } from "@/lib/portfolio/companies";
import { requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "Co-invest" };

const TITLE = "Co-invest";
const DESCRIPTION = "Share a deal with selected LPs or co-investors and collect soft commitments.";

async function Coinvest({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "investor") notFound();
  const workspaceId = ctx.workspace.id;
  const today = isoDate(new Date());

  if (!canView(ctx.access, "lp_reporting")) {
    const [preview, holdings] = await Promise.all([loadLpPreview(ctx, today), loadHoldingsPreview(workspaceId)]);
    return (
      <>
        <PageHeader title={TITLE} description={DESCRIPTION} />
        <LpWall
          ctx={ctx}
          title="Offer co-investments to your LPs"
          description="Share a deal from your pipeline with selected LPs or co-investors, each with a personal link, and see their soft commitments add up."
          preview={preview}
          holdings={holdings}
        />
      </>
    );
  }

  const offers = await listOffers(workspaceId);
  const canEdit = canEditLps(ctx);
  const newOffer = canEdit ? <ButtonLink href={`/w/${slug}/portfolio/coinvest/new`}>New offer</ButtonLink> : null;

  return (
    <Stack>
      <PageHeader title={TITLE} description={DESCRIPTION} actions={newOffer} />
      <ReadOnlyBanner ctx={ctx} feature="lp_reporting" />
      <ComplianceNote>{COINVEST_NOTE}</ComplianceNote>
      {offers.length === 0 ? (
        <EmptyState title="No offers yet" actions={newOffer}>
          Create an offer from a deal in your pipeline, invite LPs or other co-investors, and collect their soft commitments.
        </EmptyState>
      ) : (
        <div className={ui.tableWrap}>
          <table className={ui.table}>
            <caption className="visually-hidden">Co-invest offers</caption>
            <thead>
              <tr>
                <th scope="col">Offer</th>
                <th scope="col">Status</th>
                <th scope="col" className={ui.num}>
                  Responses
                </th>
                <th scope="col" className={ui.num}>
                  Soft-committed
                </th>
                <th scope="col">Deadline</th>
              </tr>
            </thead>
            <tbody>
              {offers.map((o) => {
                const state = offerState(o, today);
                return (
                  <tr key={o.id}>
                    <td>
                      <div className={hs.cellMain}>
                        <Link href={`/w/${slug}/portfolio/coinvest/${o.id}`}>{o.title}</Link>
                        <span className={hs.sub}>{o.dealName}</span>
                      </div>
                    </td>
                    <td>
                      <Pill tone={OFFER_TONE[state]}>{OFFER_STATE_LABEL[state]}</Pill>
                    </td>
                    <td className={ui.num}>
                      {o.responded} of {o.invited}
                    </td>
                    <td className={ui.num}>
                      <div className={hs.numCell}>
                        <span>{money(o.softTotal, o.currency)}</span>
                        {o.allocation ? (
                          <span className={hs.sub}>
                            {percent(o.softTotal / o.allocation, { ratio: true, digits: 0 })} of {money(o.allocation, o.currency)}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="num">{o.deadline ? date(o.deadline) : DASH}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Stack>
  );
}

export default function CoinvestPage({ params }: PageProps<"/w/[slug]/portfolio/coinvest">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <Coinvest params={params} />
    </Suspense>
  );
}
