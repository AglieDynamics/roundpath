import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SourcingFeed } from "@/components/portfolio/sourcing/SourcingFeed";
import { ThesisForm } from "@/components/portfolio/sourcing/ThesisForm";
import s from "@/components/portfolio/sourcing/sourcing.module.css";
import { ButtonLink } from "@/components/ui/Button";
import { Card, PageHeader } from "@/components/ui/Layout";
import { ReadOnlyBanner, SoftWall } from "@/components/ui/SoftWall";
import { Alert, EmptyState, PageSkeleton } from "@/components/ui/States";
import { canUse, canView } from "@/lib/entitlements";
import { integer } from "@/lib/format";
import { loadGeography, loadSourcing, type SourcingEntry } from "@/lib/portfolio/sourcing";
import { STRONG_FIT_SCORE } from "@/lib/portfolio/sourcing-score";
import { hasThesisCriteria, thesisFormValues } from "@/lib/portfolio/thesis";
import { hasRole, requireWorkspace, type WorkspaceContext } from "@/lib/session";
import { COMPANY_STAGE_LABEL } from "@/lib/taxonomy";

const TITLE = "Sourcing";
const DESCRIPTION = "Startups listed on RoundPath, ranked by fit with your thesis.";

/** Matches beyond the plan's limit: their scores and stages only, from the investor's own ranking. */
function LockedPreview({ entries }: { entries: SourcingEntry[] }) {
  return (
    <ul className={s.lockedList}>
      {entries.map(({ listing, fit }) => (
        <li key={listing.workspaceId}>
          <b className="num">{fit.score}</b>
          <span>
            {COMPANY_STAGE_LABEL[listing.stage]} startup{listing.country ? ` in ${listing.country}` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Matches({ ctx, entries, hidden, listed }: { ctx: WorkspaceContext; entries: SourcingEntry[]; hidden: SourcingEntry[]; listed: number }) {
  const slug = ctx.workspace.slug;
  const limit = ctx.access.limits.sourcingResults;
  const visible = entries.slice(0, limit);
  const locked = entries.slice(visible.length);
  const strong = entries.filter((e) => e.fit.score >= STRONG_FIT_SCORE).length;
  const canHide = hasRole(ctx, "member");
  const canAdd = canHide && canUse(ctx.access, "portfolio");

  if (listed === 0) {
    return (
      <EmptyState title="No startups listed yet">
        Founders publish listings from their Raise workspace. New ones show here, ranked against your thesis, and your
        weekly digest flags those scoring {STRONG_FIT_SCORE} or more.
      </EmptyState>
    );
  }

  return (
    <div className={s.stack}>
      <div className={s.sectionHead}>
        <h2>Ranked by fit</h2>
        <p className="num">
          {integer(entries.length)} {entries.length === 1 ? "startup" : "startups"} · {integer(strong)} scoring {STRONG_FIT_SCORE}+
        </p>
      </div>
      {!canView(ctx.access, "portfolio") ? (
        <Alert>
          Add startups to a deal pipeline with diligence and IC memos on Investor Pro.{" "}
          <a href={`/w/${slug}/settings/billing`}>See plans</a>
        </Alert>
      ) : null}
      {visible.length === 0 ? (
        <EmptyState title="You’ve hidden every listing">Bring one back from the hidden list below.</EmptyState>
      ) : null}
      <SourcingFeed slug={slug} entries={visible} hidden={hidden} canHide={canHide} canAdd={canAdd} />
      {locked.length > 0 ? (
        <SoftWall
          ctx={ctx}
          feature="sourcing_all"
          title={`${integer(locked.length)} more ${locked.length === 1 ? "startup matches" : "startups match"} your thesis`}
          description={`Your plan shows your top ${integer(limit)} matches.`}
          preview={<LockedPreview entries={locked} />}
        />
      ) : null}
    </div>
  );
}

async function SourcingContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "investor") notFound();
  const [data, geography] = await Promise.all([loadSourcing(ctx), loadGeography()]);
  const ranked = hasThesisCriteria(data.thesis);

  return (
    <>
      <PageHeader
        title={TITLE}
        description={DESCRIPTION}
        actions={
          canView(ctx.access, "portfolio") ? (
            <ButtonLink href={`/w/${slug}/portfolio/deals`} variant="secondary">
              Open deals
            </ButtonLink>
          ) : null
        }
      />
      <div className={s.stack}>
        <ReadOnlyBanner ctx={ctx} feature="portfolio" />
        <div className={s.layout}>
          <section aria-label="Listed startups">
            {ranked ? (
              <Matches ctx={ctx} entries={data.matches} hidden={data.hidden} listed={data.listed} />
            ) : (
              <EmptyState title="Set your thesis to rank startups">
                {integer(data.listed)} {data.listed === 1 ? "startup is" : "startups are"} listed now. Pick the stages,
                sectors and countries you invest in, and each one gets a fit score out of 100: stage 35, sector 35,
                geography 15 and round size 15.
              </EmptyState>
            )}
          </section>
          <aside className={s.aside}>
            <Card title="Your thesis">
              <ThesisForm
                slug={slug}
                initial={thesisFormValues(data.thesis)}
                countries={geography.countries}
                regions={geography.regions}
                canEdit={hasRole(ctx, "member")}
              />
            </Card>
          </aside>
        </div>
      </div>
    </>
  );
}

export default function SourcingPage({ params }: PageProps<"/w/[slug]/portfolio/sourcing">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <SourcingContent params={params} />
    </Suspense>
  );
}
