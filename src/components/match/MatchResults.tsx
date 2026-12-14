import { PipelineProvider, PipelineSetupNote, PipelineToolbar } from "@/components/site/Pipeline";
import { SignInNotice, authHrefs } from "@/components/site/SignInNotice";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/States";
import { getShortlistedIds } from "@/lib/directory/shortlist";
import type { DirectoryData } from "@/lib/directory/types";
import { FREE_LIMITS, type Viewer } from "@/lib/directory/viewer";
import { integer } from "@/lib/format";
import { matchHref } from "@/lib/match/params";
import { STRONG_MATCH_SCORE, rankInvestors, type MatchInput } from "@/lib/match/score";
import { matchContext } from "@/lib/match/server";
import { getOutcomeEvidence } from "@/lib/outcomes/evidence";
import { MatchCard } from "./MatchCard";
import { ScoreLegend } from "./ScoreGraphics";
import s from "./match.module.css";

/**
 * Ranks the whole directory for `input`, with the published outcome evidence, and lists the
 * top results the viewer's plan allows.
 */
export async function MatchResults({ input, data, viewer }: { input: MatchInput; data: DirectoryData; viewer: Viewer | null }) {
  const limit = viewer?.limits.matchResults ?? FREE_LIMITS.matchResults;
  const [evidence, shortlisted] = await Promise.all([getOutcomeEvidence(), viewer ? getShortlistedIds(viewer.user.id) : []]);
  const outcome = rankInvestors(input, data.investors, matchContext(data, evidence), limit);
  const savedIds = new Set(shortlisted);
  const here = matchHref(input);
  const signInHref = viewer ? null : authHrefs(here).signIn;
  const [firstWorkspace, ...otherWorkspaces] = viewer?.pipelineWorkspaces ?? [];

  const header = (
    <div className={s.resultsHead}>
      <div>
        <h2>
          <span className="num">{integer(outcome.strong)}</span> strong {outcome.strong === 1 ? "match" : "matches"}
        </h2>
        <p className={s.resultsSub}>
          Scoring {STRONG_MATCH_SCORE} or more, out of <span className="num">{integer(outcome.inView)}</span> investors in view. Top{" "}
          <span className="num">{integer(outcome.top.length)}</span> shown.
        </p>
      </div>
      <ScoreLegend />
    </div>
  );

  if (outcome.top.length === 0) {
    return (
      <>
        {header}
        <EmptyState
          title="No investors in view"
          actions={
            <ButtonLink href={matchHref({ ...input, investorType: "all", onlyWithData: false })} variant="secondary">
              Show all investor types
            </ButtonLink>
          }
        >
          Turn off “Only firms with stage or sector data” or choose another investor type.
        </EmptyState>
      </>
    );
  }

  const list = (pipeline: boolean) => (
    <ol className={s.list}>
      {outcome.top.map((match, i) => (
        <MatchCard
          key={match.investor.id}
          match={match}
          rank={i + 1}
          saved={savedIds.has(match.investor.id)}
          signInHref={signInHref}
          pipeline={pipeline}
        />
      ))}
    </ol>
  );

  return (
    <>
      {header}
      {!viewer ? <SignInNotice next={here} /> : null}
      {viewer && !firstWorkspace ? <PipelineSetupNote /> : null}
      {firstWorkspace ? (
        <PipelineProvider
          workspaces={[firstWorkspace, ...otherWorkspaces]}
          investorIds={outcome.top.map((m) => m.investor.id)}
          match={input}
        >
          <PipelineToolbar />
          {list(true)}
        </PipelineProvider>
      ) : (
        list(false)
      )}
    </>
  );
}
