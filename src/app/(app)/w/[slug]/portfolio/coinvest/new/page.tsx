import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { OfferForm } from "@/components/lp/CoinvestForms";
import { ComplianceNote } from "@/components/lp/ComplianceNote";
import hs from "@/components/portfolio/positions/holdings.module.css";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader, Stack } from "@/components/ui/Layout";
import { Alert, EmptyState, PageSkeleton } from "@/components/ui/States";
import { canView } from "@/lib/entitlements";
import { isoDate } from "@/lib/format";
import { listDealChoices } from "@/lib/lp/coinvest";
import { canEditLps } from "@/lib/lp/lps";
import { COINVEST_NOTE } from "@/lib/lp/rules";
import { requireWorkspace } from "@/lib/session";
import { DEAL_STAGE_LABEL } from "@/lib/taxonomy";

export const metadata: Metadata = { title: "New co-invest offer" };

/** "Share for co-invest": /w/{slug}/portfolio/coinvest/new?deal={dealId} preselects the deal. */
async function NewOffer({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: PageProps<"/w/[slug]/portfolio/coinvest/new">["searchParams"] }) {
  const [{ slug }, raw] = await Promise.all([params, searchParams]);
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "investor" || !canView(ctx.access, "lp_reporting")) notFound();
  const deals = await listDealChoices(ctx.workspace.id);
  const requested = typeof raw.deal === "string" ? raw.deal : "";
  const defaultDeal = deals.find((d) => d.id === requested) ?? deals[0];

  return (
    <>
      <Link href={`/w/${slug}/portfolio/coinvest`} className={hs.back}>
        <span aria-hidden="true">←</span> Co-invest
      </Link>
      <Stack>
        <PageHeader title="Share a deal for co-invest" description="Create the offer, then invite LPs or other co-investors from its page." />
        <ComplianceNote>{COINVEST_NOTE}</ComplianceNote>
        {!canEditLps(ctx) ? (
          <Alert tone="warn">Creating offers needs member access on a plan with LP reporting.</Alert>
        ) : !defaultDeal ? (
          <EmptyState title="No deals yet" actions={<ButtonLink href={`/w/${slug}/portfolio/deals`}>Open deals</ButtonLink>}>
            Offers are made from a deal in your pipeline. Add the deal first.
          </EmptyState>
        ) : (
          <OfferForm
            slug={slug}
            today={isoDate(new Date())}
            defaultDealId={defaultDeal.id}
            deals={deals.map((d) => ({
              id: d.id,
              name: d.name,
              label: `${d.name} · ${DEAL_STAGE_LABEL[d.stage]}`,
              currency: d.currency,
            }))}
          />
        )}
      </Stack>
    </>
  );
}

export default function NewOfferPage({ params, searchParams }: PageProps<"/w/[slug]/portfolio/coinvest/new">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={2} />}>
      <NewOffer params={params} searchParams={searchParams} />
    </Suspense>
  );
}
