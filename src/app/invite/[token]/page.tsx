import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import auth from "@/components/auth/auth.module.css";
import { AuthSkeleton } from "@/components/auth/AuthSkeleton";
import { AcceptInviteButton, SwitchAccountButton } from "@/components/settings/AcceptInvite";
import s from "@/components/settings/settings.module.css";
import { ButtonLink } from "@/components/ui/Button";
import { findInviteByToken } from "@/lib/members/membership";
import { INVITE_PROBLEM_COPY, inviteProblem, inviteTokenSchema, ROLE_DESCRIPTION, ROLE_LABEL } from "@/lib/members/rules";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Join a workspace", robots: { index: false, follow: false } };

function Problem({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  return (
    <section className={auth.card} aria-labelledby="invite-title">
      <h1 id="invite-title">{title}</h1>
      <p>{body}</p>
      <div className={s.actionWrap}>
        {children}
        <ButtonLink href="/app" variant={children ? "secondary" : "primary"}>
          Open your workspaces
        </ButtonLink>
      </div>
    </section>
  );
}

async function Invite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const path = `/invite/${encodeURIComponent(token)}`;
  const user = await requireUser(path);
  const parsed = inviteTokenSchema.safeParse(token);
  const invite = parsed.success ? await findInviteByToken(parsed.data) : null;
  if (!invite) return <Problem {...INVITE_PROBLEM_COPY.not_found} />;

  const problem = inviteProblem(invite, user.email, new Date());
  if (problem === "wrong_email") {
    return (
      <Problem
        title={INVITE_PROBLEM_COPY.wrong_email.title}
        body={`This invite was sent to ${invite.email}, and you’re signed in as ${user.email}. ${INVITE_PROBLEM_COPY.wrong_email.body}`}
      >
        <SwitchAccountButton next={path} />
      </Problem>
    );
  }
  if (problem) return <Problem {...INVITE_PROBLEM_COPY[problem]} />;

  return (
    <section className={auth.card} aria-labelledby="invite-title">
      <h1 id="invite-title">Join {invite.workspaceName}</h1>
      <p>{invite.inviterName} invited you to work together on RoundPath.</p>
      <dl className={s.inviteFacts}>
        <div>
          <dt>Workspace</dt>
          <dd>{invite.workspaceName}</dd>
        </div>
        <div>
          <dt>Your role</dt>
          <dd>{ROLE_LABEL[invite.role]}</dd>
        </div>
        <div>
          <dt>Signed in as</dt>
          <dd>{user.email}</dd>
        </div>
      </dl>
      <p>{ROLE_DESCRIPTION[invite.role]}</p>
      <AcceptInviteButton token={token} workspaceName={invite.workspaceName} />
    </section>
  );
}

export default function InvitePage({ params }: PageProps<"/invite/[token]">) {
  return (
    <Suspense fallback={<AuthSkeleton />}>
      <Invite params={params} />
    </Suspense>
  );
}
