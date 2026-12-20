import type { Metadata } from "next";
import { Suspense } from "react";
import { BackToTop } from "@/components/landing/BackToTop";
import { MatchForm } from "@/components/match/MatchForm";
import { MatchResults } from "@/components/match/MatchResults";
import { MatchResultsSkeleton, MatchSkeleton } from "@/components/match/MatchSkeleton";
import s from "@/components/match/match.module.css";
import { PageBand } from "@/components/site/PageBand";
import f from "@/components/site/filters.module.css";
import { SectionError } from "@/components/site/SectionError";
import { PendingRegion, UrlTransitionProvider } from "@/components/site/UrlTransition";
import site from "@/components/site/site.module.css";
import { ButtonLink } from "@/components/ui/Button";
import { getDirectoryData } from "@/lib/directory/investors";
import { getViewer } from "@/lib/directory/viewer";
import { integer } from "@/lib/format";
import { DEFAULT_MATCH_INPUT, hasMatchParams, matchHref, parseMatchParams } from "@/lib/match/params";
import { componentRange } from "@/lib/match/score";
import { getMatchProfile } from "@/lib/match/server";
import { MIN_EVIDENCE_OUTCOMES, MIN_EVIDENCE_PARTIES } from "@/lib/outcomes/model";

export const metadata: Metadata = {
  title: "Match",
  description:
    "Rank every investor in the RoundPath directory against your round: stage, sector, geography, cheque size, fund vintage, keywords, and how often they reply and how active they are.",
};

async function MatchWorkbench({ searchParams }: Pick<PageProps<"/match">, "searchParams">) {
  const raw = await searchParams;
  const [viewer, data] = await Promise.all([getViewer(), getDirectoryData()]);
  // A bare /match link picks up where a signed-in person left off.
  const saved = viewer && !hasMatchParams(raw) ? await getMatchProfile(viewer.user.id) : null;
  const input = saved ?? parseMatchParams(raw);
  const countries = data.facets.countries.map((c) => c.value).sort((a, b) => a.localeCompare(b));

  return (
    <UrlTransitionProvider>
      <div className={f.split}>
        <MatchForm initial={input} regions={data.facets.regions} countries={countries} signedIn={viewer !== null} />
        <PendingRegion label="Match results">
          <div className={s.results}>
            {saved ? (
              <div className={site.notice}>
                <p>Showing the round you last matched.</p>
                <ButtonLink href={matchHref(DEFAULT_MATCH_INPUT)} variant="secondary" size="small">
                  Start over
                </ButtonLink>
              </div>
            ) : null}
            <SectionError title="Matches didn’t load">
              <Suspense fallback={<MatchResultsSkeleton />}>
                <MatchResults input={input} data={data} viewer={viewer} />
              </Suspense>
            </SectionError>
          </div>
        </PendingRegion>
      </div>
    </UrlTransitionProvider>
  );
}

export default function MatchPage({ searchParams }: PageProps<"/match">) {
  return (
    <>
      <PageBand kicker="Match" title="Find the investors who fit your round">
        Every investor in the directory, ranked on stage, sector, geography, cheque size, fund vintage and your
        keywords, then on how often they reply and how active they are once RoundPath has enough outcomes on record.
        Change anything and the ranking updates.
      </PageBand>
      <div className={`wrap ${site.main}`}>
        <SectionError title="Match didn’t load">
          <Suspense fallback={<MatchSkeleton />}>
            <MatchWorkbench searchParams={searchParams} />
          </Suspense>
        </SectionError>
        <p className={s.footnote}>
          Scores add stage 25, sector 25, geography 15, cheque size 15, recency 10 and keywords 10. Missing data earns a
          small neutral score. Two more parts learn from outcomes founders and investors record on RoundPath: response,{" "}
          <span className="num">{componentRange("response")}</span>, for how often an investor replies, and intent,{" "}
          <span className="num">{componentRange("intent")}</span>, for their meetings and investments in the past year.
          Each counts only once it rests on at least <span className="num">{integer(MIN_EVIDENCE_OUTCOMES)}</span>{" "}
          outcomes from at least <span className="num">{integer(MIN_EVIDENCE_PARTIES)}</span> different founders on paid
          plans, updates once a day, and uses counts only, never names or messages. Scores stay between 0 and 100. A score
          is a guide to fit, not a promise of interest.
        </p>
      </div>
      <BackToTop />
    </>
  );
}
