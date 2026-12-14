import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import s from "@/components/account/account.module.css";
import { ProfileForm } from "@/components/account/ProfileForm";
import { DeleteAccount } from "@/components/settings/DeleteAccount";
import settings from "@/components/settings/settings.module.css";
import { Card, PageHeader, Stack } from "@/components/ui/Layout";
import { Alert, PageSkeleton } from "@/components/ui/States";
import { accountDeletionPlan } from "@/lib/account/deletion";
import { accountBlockerMessage, type AccountBlocker, type WorkspaceRef } from "@/lib/account/deletion-rules";
import { accountReauthFor } from "@/lib/account/reauth";
import { LEGAL_ENTITY } from "@/lib/legal";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Your account" };

const names = new Intl.ListFormat("en-GB", { type: "conjunction" });

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** One side of what deleting the account does, each workspace with a way to its exports. */
function WorkspaceGroup({ title, workspaces, empty }: { title: string; workspaces: readonly WorkspaceRef[]; empty: string }) {
  return (
    <section className={settings.deleteGroup} aria-label={title}>
      <h3>{title}</h3>
      {workspaces.length === 0 ? (
        <p className={s.muted}>{empty}</p>
      ) : (
        <ul>
          {workspaces.map((w) => (
            <li key={w.id}>
              <b>{w.name}</b>
              <Link href={`/w/${w.slug}/settings#export`}>Exports</Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The blocker in words, with the privacy address (when it names it) as a mail link. */
function BlockerItem({ blocker }: { blocker: AccountBlocker }) {
  const email = LEGAL_ENTITY.privacyEmail;
  const [before, ...rest] = accountBlockerMessage(blocker, email).split(email);
  return (
    <li>
      {before}
      {rest.length > 0 ? (
        <>
          <a href={`mailto:${email}`}>{email}</a>
          {rest.join(email)}
        </>
      ) : null}{" "}
      {blocker.reason === "only_owner" ? <Link href={`/w/${blocker.workspace.slug}/settings/members`}>Open members</Link> : null}
    </li>
  );
}

async function DeleteAccountCard({ userId, email }: { userId: string; email: string }) {
  const [plan, reauth] = await Promise.all([accountDeletionPlan(userId), accountReauthFor(userId)]);
  const consequence = (
    <p>
      This deletes your account
      {plan.remove.length > 0
        ? ` and ${plural(plan.remove.length, "workspace")} with everything in them: ${names.format(plan.remove.map((w) => w.name))}`
        : ""}
      {plan.leave.length > 0 ? `, and takes you out of ${plural(plan.leave.length, "shared workspace")}` : ""}. You’ll be
      signed out straight away. This can’t be undone.
    </p>
  );

  return (
    <Card title="Delete your account" className={settings.danger}>
      <Stack>
        <p className={s.muted}>
          Download what you want to keep first: your <a href="/shortlist/export">Shortlist as CSV</a>, and the exports in each
          workspace’s settings.
        </p>
        <div className={settings.deleteGroups}>
          <WorkspaceGroup
            title="Deleted with your account"
            workspaces={plan.remove}
            empty="None. Every workspace you’re in has other members."
          />
          <WorkspaceGroup title="You leave, the others keep them" workspaces={plan.leave} empty="None." />
        </div>
        <p className={s.muted}>
          Your sign-in, sessions, Shortlist, Match profile and connected mailboxes go too. Subscriptions of deleted
          workspaces end straight away, without a refund for the rest of the period. A HubSpot connection you made in a
          shared workspace passes to another owner there. The audit log keeps its record of what happened, naming you by user
          id, as the <Link href="/privacy#retention">privacy policy</Link> explains.
        </p>
        {plan.blockers.length > 0 ? (
          <Alert tone="warn" title="Before you can delete your account">
            <ul className={settings.blockers}>
              {plan.blockers.map((blocker) => (
                <BlockerItem key={blocker.reason === "reviewer" ? "reviewer" : `${blocker.reason}-${blocker.workspace.id}`} blocker={blocker} />
              ))}
            </ul>
          </Alert>
        ) : null}
        <DeleteAccount email={email} blocked={plan.blockers.length > 0} consequence={consequence} reauth={reauth} />
      </Stack>
    </Card>
  );
}

async function Profile() {
  const user = await requireUser("/account");
  return (
    <>
      <PageHeader title="Profile" description="How you appear to people in your workspaces." />
      <Stack>
        <Card title="Name">
          <ProfileForm name={user.name} />
        </Card>
        <Card title="Email">
          <Stack tight>
            <p>{user.email}</p>
            <p className={s.muted}>You sign in with this address, and workspace invites must be sent to it.</p>
          </Stack>
        </Card>
        <DeleteAccountCard userId={user.id} email={user.email} />
      </Stack>
    </>
  );
}

export default function AccountPage() {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <Profile />
    </Suspense>
  );
}
