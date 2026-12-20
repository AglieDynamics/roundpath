import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { DeckVersionCard } from "@/components/raise/decks/DeckLinks";
import { DecksPreview } from "@/components/raise/decks/DecksPreview";
import { UploadDeckButton } from "@/components/raise/decks/DeckUpload";
import { Kpis, PageHeader, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner, SoftWall } from "@/components/ui/SoftWall";
import { EmptyState, PageSkeleton } from "@/components/ui/States";
import { canUse, canView } from "@/lib/entitlements";
import { DASH, duration, integer, relativeDays } from "@/lib/format";
import { listBoardInvestors, listDeckLinks, listDeckVersions } from "@/lib/raise/decks";
import { linkState } from "@/lib/raise/links-rules";
import { hasRole, requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "Decks and links" };

const DESCRIPTION = "Upload versions of your deck and send each investor a tracked link: who opened it, and time on every page.";

async function Decks({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "founder") notFound();
  const workspaceId = ctx.workspace.id;

  const [decks, links, investors] = await Promise.all([
    listDeckVersions(workspaceId),
    listDeckLinks(workspaceId),
    listBoardInvestors(workspaceId),
  ]);

  if (!canView(ctx.access, "raise_crm")) {
    return (
      <>
        <PageHeader title="Decks and links" description={DESCRIPTION} />
        <SoftWall
          ctx={ctx}
          feature="raise_crm"
          title="Know who reads your deck"
          description="Tracked links show who opened your deck, when, and how long they spent on each page, with expiry, passwords and download control per link."
          preview={<DecksPreview decks={decks} links={links} investors={investors} />}
        />
      </>
    );
  }

  const canEdit = canUse(ctx.access, "raise_crm") && hasRole(ctx, "member");
  const now = new Date();
  const opens = links.reduce((n, l) => n + l.stats.opens, 0);
  const totalMs = links.reduce((n, l) => n + l.stats.totalMs, 0);
  const lastOpened = links.reduce<Date | null>(
    (latest, l) => (l.stats.lastViewedAt && (!latest || l.stats.lastViewedAt > latest) ? l.stats.lastViewedAt : latest),
    null,
  );
  const deckOptions = decks.map((d) => ({ id: d.id, label: d.label, version: d.version }));
  const investorOptions = investors.map((i) => ({ id: i.id, name: i.name, contactName: i.contactName }));

  return (
    <Stack>
      <PageHeader
        title="Decks and links"
        description={DESCRIPTION}
        actions={<UploadDeckButton slug={slug} disabled={!canEdit} first={decks.length === 0} />}
      />
      <ReadOnlyBanner ctx={ctx} feature="raise_crm" />

      {decks.length === 0 ? (
        <EmptyState title="No deck yet">
          Upload your deck as a PDF (up to 50 MB). Then create a link for each investor and see who opens it.
        </EmptyState>
      ) : (
        <>
          <Kpis
            items={[
              { label: "Active links", value: integer(links.filter((l) => linkState(l, now) === "active").length) },
              { label: "Opens", value: integer(opens) },
              { label: "Time spent", value: opens > 0 ? duration(totalMs) : DASH },
              { label: "Last opened", value: lastOpened ? relativeDays(lastOpened, now) : DASH },
            ]}
          />
          {decks.map((deck, i) => (
            <DeckVersionCard
              key={deck.id}
              slug={slug}
              deck={deck}
              latest={i === 0}
              links={links.filter((l) => l.deckId === deck.id)}
              deckOptions={deckOptions}
              investors={investorOptions}
              canEdit={canEdit}
              now={now}
            />
          ))}
        </>
      )}
    </Stack>
  );
}

export default function DecksPage({ params }: PageProps<"/w/[slug]/raise/decks">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <Decks params={params} />
    </Suspense>
  );
}
