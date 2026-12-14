import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { InvestorProfileView } from "@/components/directory/InvestorProfileView";
import { PageBand } from "@/components/site/PageBand";
import { SectionError } from "@/components/site/SectionError";
import { authHrefs } from "@/components/site/SignInNotice";
import site from "@/components/site/site.module.css";
import { PageSkeleton } from "@/components/ui/States";
import { getInvestorActivity, getInvestorProfile } from "@/lib/directory/investors";
import { getShortlistedIds } from "@/lib/directory/shortlist";
import { investorIdSchema } from "@/lib/directory/types";
import { getViewer } from "@/lib/directory/viewer";

function parseId(id: string): string | null {
  const parsed = investorIdSchema.safeParse(id);
  return parsed.success ? parsed.data : null;
}

async function profileFor(id: string) {
  const investorId = parseId(id);
  return investorId ? getInvestorProfile(investorId) : null;
}

export async function generateMetadata({ params }: PageProps<"/directory/[id]">): Promise<Metadata> {
  const { id } = await params;
  const investor = await profileFor(id);
  if (!investor) return { title: "Investor not found" };
  return {
    title: investor.name,
    description: investor.description ?? `${investor.type} in the RoundPath investor directory.`,
  };
}

async function InvestorContent({ params }: Pick<PageProps<"/directory/[id]">, "params">) {
  const { id } = await params;
  const investorId = parseId(id);
  if (!investorId) notFound();
  const [investor, activity, viewer] = await Promise.all([getInvestorProfile(investorId), getInvestorActivity(investorId), getViewer()]);
  if (!investor) notFound();
  const saved = viewer ? (await getShortlistedIds(viewer.user.id)).includes(investor.id) : false;
  const signInHref = viewer ? null : authHrefs(`/directory/${investor.id}`).signIn;
  return <InvestorProfileView investor={investor} activity={activity} saved={saved} signInHref={signInHref} />;
}

function ProfileFallback() {
  return (
    <>
      <PageBand kicker="Directory" title="Investor profile" />
      <div className={`wrap ${site.main}`}>
        <PageSkeleton blocks={3} />
      </div>
    </>
  );
}

export default function InvestorPage({ params }: PageProps<"/directory/[id]">) {
  return (
    <SectionError title="This investor didn’t load">
      <Suspense fallback={<ProfileFallback />}>
        <InvestorContent params={params} />
      </Suspense>
    </SectionError>
  );
}
