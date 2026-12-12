import type { Metadata } from "next";
import { Suspense } from "react";
import { initials } from "@/components/settings/initials";
import { InviteActions } from "@/components/settings/InviteActions";
import { InviteForm } from "@/components/settings/InviteForm";
import { LeaveWorkspace } from "@/components/settings/LeaveWorkspace";
import { MemberActions } from "@/components/settings/MemberActions";
import s from "@/components/settings/settings.module.css";
import { Card, PageHeader, Pill, Stack } from "@/components/ui/Layout";
import { EmptyState, PageSkeleton } from "@/components/ui/States";
import type { Access } from "@/lib/entitlements";
import { date } from "@/lib/format";
import { listMembers, listOpenInvites, seatUsage, type SeatUsage } from "@/lib/members/membership";
import { hasFreeSeat, INVITE_TTL_DAYS, inviteState, ROLE_LABEL, seatLimitMessage } from "@/lib/members/rules";
import { PLANS } from "@/lib/plans";
import { hasRole, requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "Members" };

function seatSummary(access: Access, usage: SeatUsage): string {
  const invited = usage.pendingInvites > 0 ? `, ${usage.pendingInvites} invited` : "";
  if (access.seats == null) return `${usage.members} in the workspace${invited}. No seat limit on ${PLANS[access.plan].name}.`;
  return `${usage.members} of ${access.seats} seats used${invited}.`;
}

async function Members({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  const now = new Date();
  const [members, invites, usage] = await Promise.all([
    listMembers(ctx.workspace.id),
    listOpenInvites(ctx.workspace.id),
    seatUsage(ctx.workspace.id, now),
  ]);

  const isOwner = hasRole(ctx, "owner");
  const seats = ctx.access.seats;
  const seatMessage =
    seats != null && !hasFreeSeat(seats, usage.members + usage.pendingInvites)
      ? seatLimitMessage(ctx.access.plan, seats)
      : null;
  const ownerCount = members.filter((m) => m.role === "owner").length;

  return (
    <>
      <PageHeader title="Members" description={`People in ${ctx.workspace.name} and what they can do.`} />
      <Stack>
        {isOwner ? (
          <Card title="Invite someone">
            <InviteForm slug={slug} seatMessage={seatMessage} />
          </Card>
        ) : null}

        <section aria-labelledby="people-title">
          <div className={s.sectionHead}>
            <h2 id="people-title">People</h2>
            <p className="num">{seatSummary(ctx.access, usage)}</p>
          </div>
          <ul className={s.list}>
            {members.map((member) => {
              const isSelf = member.userId === ctx.user.id;
              return (
                <li key={member.userId} className={s.row}>
                  <span className={s.avatar} aria-hidden="true">
                    {initials(member.name)}
                  </span>
                  <div className={s.who}>
                    <b>
                      {member.name}
                      {isSelf ? <Pill>You</Pill> : null}
                    </b>
                    <span>
                      {member.email} · joined {date(member.joinedAt)}
                    </span>
                  </div>
                  <Pill tone={member.role === "owner" ? "accent" : "neutral"}>{ROLE_LABEL[member.role]}</Pill>
                  {isOwner ? (
                    <MemberActions
                      slug={slug}
                      member={{ userId: member.userId, name: member.name, role: member.role }}
                      isSelf={isSelf}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-labelledby="invites-title">
          <div className={s.sectionHead}>
            <h2 id="invites-title">Invites</h2>
            <p>Open until accepted. Each link works for {INVITE_TTL_DAYS} days.</p>
          </div>
          {invites.length === 0 ? (
            <EmptyState title="No open invites">
              {isOwner
                ? "Invite someone above. Their invite shows here until they accept it."
                : "Invites an owner sends show here until they’re accepted."}
            </EmptyState>
          ) : (
            <ul className={s.list}>
              {invites.map((invite) => {
                const expired = inviteState({ ...invite, acceptedAt: null }, now) === "expired";
                return (
                  <li key={invite.id} className={s.row}>
                    <span className={s.avatar} aria-hidden="true">
                      {initials(invite.email)}
                    </span>
                    <div className={s.who}>
                      <b>{invite.email}</b>
                      <span>
                        {ROLE_LABEL[invite.role]} · {expired ? "expired" : "expires"} {date(invite.expiresAt)} · invited by{" "}
                        {invite.invitedByName}
                      </span>
                    </div>
                    <Pill tone={expired ? "warn" : "neutral"}>{expired ? "Expired" : "Pending"}</Pill>
                    {isOwner ? <InviteActions slug={slug} invite={{ id: invite.id, email: invite.email }} /> : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <Card title="Leave workspace" className={s.danger}>
          <LeaveWorkspace
            slug={slug}
            workspaceName={ctx.workspace.name}
            isLastOwner={ctx.role === "owner" && ownerCount <= 1}
          />
        </Card>
      </Stack>
    </>
  );
}

export default function MembersPage({ params }: PageProps<"/w/[slug]/settings/members">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Members params={params} />
    </Suspense>
  );
}
