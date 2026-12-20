import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { DeckViewer } from "@/components/viewer/DeckViewer";
import { EmailGate, PasswordGate } from "@/components/viewer/Gates";
import { LinkUnavailable, ViewerFrame, ViewerSkeleton } from "@/components/viewer/ViewerFrame";
import { findPublicLink, viewerGate } from "@/lib/raise/links";
import { linkState } from "@/lib/raise/links-rules";

export const metadata: Metadata = {
  title: "Shared deck",
  robots: { index: false, follow: false },
  // The slug is the capability: never send it to other sites (including the storage host).
  referrer: "no-referrer",
};

async function SharedDeck({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const link = await findPublicLink(slug);
  if (!link) notFound();

  const state = linkState(link, new Date());
  if (state !== "active") return <LinkUnavailable state={state} />;

  const { gate } = await viewerGate(link);
  if (gate === "password") {
    return (
      <ViewerFrame company={link.companyName}>
        <PasswordGate slug={slug} />
      </ViewerFrame>
    );
  }
  if (gate === "email") {
    return (
      <ViewerFrame company={link.companyName}>
        <EmailGate slug={slug} company={link.companyName} />
      </ViewerFrame>
    );
  }
  return <DeckViewer slug={slug} company={link.companyName} allowDownload={link.allowDownload} />;
}

export default function SharedDeckPage({ params }: PageProps<"/d/[slug]">) {
  return (
    <Suspense fallback={<ViewerSkeleton />}>
      <SharedDeck params={params} />
    </Suspense>
  );
}
