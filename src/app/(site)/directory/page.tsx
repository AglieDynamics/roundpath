import type { Metadata } from "next";
import { Suspense } from "react";
import { DirectoryFilters } from "@/components/directory/DirectoryFilters";
import { DirectoryResults, DirectoryResultsSkeleton } from "@/components/directory/DirectoryResults";
import { BackToTop } from "@/components/landing/BackToTop";
import { PageBand } from "@/components/site/PageBand";
import f from "@/components/site/filters.module.css";
import { SectionError } from "@/components/site/SectionError";
import { PendingRegion, UrlTransitionProvider } from "@/components/site/UrlTransition";
import site from "@/components/site/site.module.css";
import { PageSkeleton } from "@/components/ui/States";
import { getDirectoryData } from "@/lib/directory/investors";
import { constrainToFacets, parseDirectoryParams } from "@/lib/directory/query";
import { getViewer } from "@/lib/directory/viewer";

export const metadata: Metadata = {
  title: "Investor directory",
  description: "Search funds, accelerators and angel networks by stage, sector, region, country and type.",
};

async function DirectoryContent({ searchParams }: Pick<PageProps<"/directory">, "searchParams">) {
  const raw = await searchParams;
  const [viewer, data] = await Promise.all([getViewer(), getDirectoryData()]);
  const query = constrainToFacets(parseDirectoryParams(raw), data.facets);

  return (
    <UrlTransitionProvider>
      <div className={f.split}>
        <DirectoryFilters query={query} facets={data.facets} />
        <PendingRegion label="Investors">
          <SectionError title="Investors didn’t load">
            <Suspense fallback={<DirectoryResultsSkeleton />}>
              <DirectoryResults query={query} data={data} viewer={viewer} />
            </Suspense>
          </SectionError>
        </PendingRegion>
      </div>
    </UrlTransitionProvider>
  );
}

export default function DirectoryPage({ searchParams }: PageProps<"/directory">) {
  return (
    <>
      <PageBand kicker="Directory" title="Investor directory">
        Funds, accelerators and angel networks from 15 source lists, merged and checked. Filter by stage, sector and
        place, then open any firm for everything the directory knows.
      </PageBand>
      <div className={`wrap ${site.main}`}>
        <SectionError title="The directory didn’t load">
          <Suspense fallback={<PageSkeleton blocks={4} />}>
            <DirectoryContent searchParams={searchParams} />
          </Suspense>
        </SectionError>
      </div>
      <BackToTop />
    </>
  );
}
