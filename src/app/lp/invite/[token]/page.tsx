import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import auth from "@/components/auth/auth.module.css";
import { AuthSkeleton } from "@/components/auth/AuthSkeleton";
import { AcceptPortalInvite } from "@/components/lp/AcceptPortalInvite";
import { SwitchAccountButton } from "@/components/settings/AcceptInvite";
import settings from "@/components/settings/settings.module.css";
import { ButtonLink } from "@/components/ui/Button";
import { findPortalInvite } from "@/lib/lp/portal-invite";
import { PORTAL_INVITE_COPY, portalInviteProblem } from "@/lib/lp/rules";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = {
  title: "Join an LP portal",
  robots: { index: false, follow: false },
  // The token is the capability: never send it to other sites.
  referrer: "no-referrer",
};

function Problem({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  return (
    <section className={auth.card} aria-labelledby="invite-title">
      <h1 id="invite-title">{title}</h1>
      <p>{body}</p>
      <div className={settings.actionWrap}>
        {children}
        <ButtonLink href="/lp" variant={children ? "secondary" : "primary"}>
          Open your LP portal
        </ButtonLink>
      </div>
    </section>
  );
}

async function Invite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const path = `/lp/invite/${encodeURIComponent(token)}`;
  // Signing in (or creating an account) comes first, so the page never says whether a token exists.
  const user = await requireUser(path);
  const invite = await findPortalInvite(token);
  if (!invite) return <Problem {...PORTAL_INVITE_COPY.not_found} />;

  const problem = portalInviteProblem(invite, user.email, new Date());
  if (problem === "wrong_email") {
    return (
      <Problem
        title={PORTAL_INVITE_COPY.wrong_email.title}
        body={`This invite was sent to ${invite.email}, and you’re signed in as ${user.email}. ${PORTAL_INVITE_COPY.wrong_email.body}`}
      >
        <SwitchAccountButton next={path} />
      </Problem>
    );
  }
  if (problem) return <Problem {...PORTAL_INVITE_COPY[problem]} />;

  return (
    <section className={auth.card} aria-labelledby="invite-title">
      <h1 id="invite-title">{invite.managerName} LP portal</h1>
      <p>{invite.managerName} invited you to their LP portal on RoundPath.</p>
      <dl className={settings.inviteFacts}>
        <div>
          <dt>Fund manager</dt>
          <dd>{invite.managerName}</dd>
        </div>
        <div>
          <dt>Investor</dt>
          <dd>{invite.lpName}</dd>
        </div>
        <div>
          <dt>Signed in as</dt>
          <dd>{user.email}</dd>
        </div>
      </dl>
      <p>
        You’ll see your own capital account, statements and letters, and the capital calls and distributions addressed to you. Nothing else
        from the fund is shared. The fund sees the name on your RoundPath account.
      </p>
      <AcceptPortalInvite token={token} managerName={invite.managerName} />
    </section>
  );
}

export default function PortalInvitePage({ params }: PageProps<"/lp/invite/[token]">) {
  return (
    <Suspense fallback={<AuthSkeleton />}>
      <Invite params={params} />
    </Suspense>
  );
}
