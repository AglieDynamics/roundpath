import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { SharedReportsForInvestor } from "@/components/evaluate/SharedReportsForInvestor";
import { InvestorDataRoomAccess } from "@/components/raise/data-room/InvestorDataRoomAccess";
import { DeckActivity } from "@/components/raise/investor/DeckActivity";
import { DeleteInvestor } from "@/components/raise/investor/DeleteInvestor";
import { InvestorDetailsForm } from "@/components/raise/investor/InvestorDetailsForm";
import { MatchReasons } from "@/components/raise/investor/MatchReasons";
import { OutreachLog } from "@/components/raise/investor/OutreachLog";
import { StageControl } from "@/components/raise/investor/StageControl";
import { StageHistory } from "@/components/raise/investor/StageHistory";
import s from "@/components/raise/investor/investor.module.css";
import { RaiseWall } from "@/components/raise/pipeline/RaiseWall";
import { AddTaskForm } from "@/components/raise/tasks/AddTaskForm";
import { TaskList } from "@/components/raise/tasks/TaskList";
import { Card, PageHeader } from "@/components/ui/Layout";
import { ReadOnlyBanner } from "@/components/ui/SoftWall";
import { PageSkeleton } from "@/components/ui/States";
import { canView } from "@/lib/entitlements";
import { date, isoDate, money } from "@/lib/format";
import { loadSharedReportsForInvestor } from "@/lib/evaluate/shared-reports";
import { listGrants } from "@/lib/raise/data-room";
import { loadDeckActivity, loadInvestor, loadOutreach, loadStageEvents } from "@/lib/raise/investor-detail";
import { canEditRaise } from "@/lib/raise/pipeline";
import { listMembers, listTasks } from "@/lib/raise/tasks";
import { requireWorkspace } from "@/lib/session";
import { RAISE_STAGE_LABEL } from "@/lib/taxonomy";

async function InvestorPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "founder") notFound();
  if (!canView(ctx.access, "raise_crm")) {
    return (
      <>
        <PageHeader title="Investor" />
        <RaiseWall
          ctx={ctx}
          title="Keep every investor conversation in one place"
          description="Contacts, warm intro paths, outreach, tasks, deck views and Match reasons for each investor on your board."
        />
      </>
    );
  }
  if (!z.uuid().safeParse(id).success) notFound();
  const workspaceId = ctx.workspace.id;
  const investor = await loadInvestor(workspaceId, id);
  if (!investor) notFound();

  const now = new Date();
  const today = isoDate(now);
  const canEdit = canEditRaise(ctx);
  const [outreach, events, deckActivity, dataRoomGrants, sharedReports, openTasks, doneTasks, members] = await Promise.all([
    loadOutreach(workspaceId, id),
    loadStageEvents(id),
    loadDeckActivity(workspaceId, id),
    listGrants(workspaceId, { raiseInvestorId: id }),
    loadSharedReportsForInvestor(workspaceId, id),
    listTasks(workspaceId, { status: "open", raiseInvestorId: id }),
    listTasks(workspaceId, { status: "done", raiseInvestorId: id, limit: 20 }),
    listMembers(workspaceId),
  ]);
  const meta = [investor.investorType, investor.location].filter(Boolean).join(" · ");

  return (
    <>
      <Link href={`/w/${slug}/raise`} className={s.back}>
        <span aria-hidden="true">←</span> Pipeline
      </Link>
      <PageHeader
        title={investor.name}
        description={
          meta || investor.website ? (
            <span className={s.meta}>
              {meta ? <span>{meta}</span> : null}
              {investor.website ? (
                <a href={investor.website} target="_blank" rel="noopener noreferrer">
                  {investor.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
                </a>
              ) : null}
            </span>
          ) : undefined
        }
        actions={canEdit ? <DeleteInvestor slug={slug} investorId={investor.id} name={investor.name} /> : null}
      />
      <div className={s.column}>
        <ReadOnlyBanner ctx={ctx} feature="raise_crm" />
        <div className={s.layout}>
          <div className={s.column}>
            <Card title="Details">
              <InvestorDetailsForm
                slug={slug}
                investorId={investor.id}
                canEdit={canEdit}
                details={{
                  stage: investor.stage,
                  contactName: investor.contactName,
                  contactEmail: investor.contactEmail,
                  warmIntroPath: investor.warmIntroPath,
                  amountTargeted: investor.amountTargeted,
                  amountCommitted: investor.amountCommitted,
                  nextStep: investor.nextStep,
                  dueDate: investor.dueDate,
                  passReason: investor.passReason,
                  notes: investor.notes,
                }}
              />
            </Card>
            <Card title="Outreach">
              <OutreachLog slug={slug} investorId={investor.id} entries={outreach} today={today} canEdit={canEdit} />
            </Card>
            <Card title="Tasks">
              <div className={s.formStack}>
                {canEdit ? <AddTaskForm slug={slug} members={members} investorId={investor.id} /> : null}
                <TaskList
                  slug={slug}
                  tasks={[...openTasks, ...doneTasks]}
                  today={today}
                  canEdit={canEdit}
                  showInvestor={false}
                  label={`Tasks for ${investor.name}`}
                  emptyTitle="No tasks for this investor"
                  emptyText={canEdit ? "Add a follow-up above and it shows up in your daily digest when due." : undefined}
                />
              </div>
            </Card>
          </div>
          <div className={s.column}>
            <Card title="Stage" className={s.stageCard}>
              {canEdit ? (
                <StageControl
                  slug={slug}
                  investorId={investor.id}
                  name={investor.name}
                  stage={investor.stage}
                  hasDeckLink={deckActivity.links.length > 0}
                />
              ) : (
                <p>{RAISE_STAGE_LABEL[investor.stage]}</p>
              )}
              <dl className={s.facts}>
                <div>
                  <dt>In this stage since</dt>
                  <dd>{date(investor.stageChangedAt)}</dd>
                </div>
                <div>
                  <dt>First contact</dt>
                  <dd>{date(investor.firstContactAt)}</dd>
                </div>
                <div>
                  <dt>First reply</dt>
                  <dd>{date(investor.firstReplyAt)}</dd>
                </div>
                <div>
                  <dt>Targeted</dt>
                  <dd className="num">{money(investor.amountTargeted, investor.currency)}</dd>
                </div>
                <div>
                  <dt>Committed</dt>
                  <dd className="num">{money(investor.amountCommitted, investor.currency)}</dd>
                </div>
                <div>
                  <dt>Round</dt>
                  <dd>{investor.roundName}</dd>
                </div>
              </dl>
            </Card>
            <Card title="Match reasons">
              <MatchReasons score={investor.matchScore} reasons={investor.matchReasons ?? []} fromDirectory={investor.investorId !== null} />
            </Card>
            <Card title="Deck views">
              <DeckActivity slug={slug} links={deckActivity.links} sessions={deckActivity.sessions} now={now} />
            </Card>
            <Card title="Data room">
              <InvestorDataRoomAccess slug={slug} grants={dataRoomGrants} now={now} />
            </Card>
            <Card title="Shared reports">
              <SharedReportsForInvestor slug={slug} reports={sharedReports} />
            </Card>
            <Card title="Stage history">
              <StageHistory events={events} addedAt={investor.createdAt} />
            </Card>
          </div>
        </div>
      </div>
    </>
  );
}

export default function InvestorRoute({ params }: PageProps<"/w/[slug]/raise/investors/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={4} />}>
      <InvestorPage params={params} />
    </Suspense>
  );
}
