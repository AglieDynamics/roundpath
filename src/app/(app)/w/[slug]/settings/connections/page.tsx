import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ConnectedMailbox, MailboxPanel, MailboxPrivacy } from "@/components/integrations/mail/MailboxPanel";
import { MatchAddresses } from "@/components/integrations/mail/MatchAddresses";
import { RaiseWall } from "@/components/raise/pipeline/RaiseWall";
import { PageHeader, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner } from "@/components/ui/SoftWall";
import { Alert, PageSkeleton } from "@/components/ui/States";
import { canUse, canView } from "@/lib/entitlements";
import { configuredMailProviders } from "@/lib/integrations/mail/clients";
import { findMailbox, loadBoardAddresses } from "@/lib/integrations/mail/connections";
import { connectionsNotice } from "@/lib/integrations/mail/notices";
import { hasRole, requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "Connections" };

const TITLE = "Connections";
const DESCRIPTION = "Connect your Gmail or Outlook and emails with investors on your raise board are logged on their cards.";

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

async function Connections({ params, searchParams }: Pick<PageProps<"/w/[slug]/settings/connections">, "params" | "searchParams">) {
  const { slug } = await params;
  const query = await searchParams;
  const ctx = await requireWorkspace(slug);
  if (ctx.workspace.kind !== "founder") notFound();
  const mailbox = await findMailbox(ctx.workspace.id, ctx.user.id);
  if (!canView(ctx.access, "raise_crm")) {
    return (
      <Stack>
        <PageHeader title={TITLE} description={DESCRIPTION} />
        {/* Disconnecting never depends on the plan. */}
        {mailbox ? <ConnectedMailbox slug={slug} mailbox={mailbox} canConnect={false} /> : null}
        <RaiseWall
          ctx={ctx}
          title="Log investor emails automatically"
          description="Connect Gmail or Outlook and every email with an investor on your board lands on their card, with its date and subject."
        />
      </Stack>
    );
  }

  const addresses = mailbox ? await loadBoardAddresses(ctx.workspace.id, mailbox.matchAddresses) : null;
  const isMember = hasRole(ctx, "member");
  const canConnect = isMember && canUse(ctx.access, "raise_crm");
  const notice = connectionsNotice({
    connected: first(query.connected),
    error: first(query.error),
    provider: first(query.provider),
    disconnected: first(query.disconnected),
    revoke: first(query.revoke),
  });

  return (
    <Stack>
      <PageHeader title={TITLE} description={DESCRIPTION} />
      {notice ? <Alert tone={notice.tone}>{notice.text}</Alert> : null}
      <ReadOnlyBanner ctx={ctx} feature="raise_crm" />
      {isMember ? null : <Alert>Viewers can’t connect a mailbox. Ask the workspace owner for member access.</Alert>}
      <MailboxPanel slug={slug} mailbox={mailbox} providers={configuredMailProviders()} canConnect={canConnect} />
      {addresses ? <MatchAddresses slug={slug} addresses={addresses} canAdd={canConnect} /> : null}
      <MailboxPrivacy />
    </Stack>
  );
}

export default function ConnectionsPage({ params, searchParams }: PageProps<"/w/[slug]/settings/connections">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={2} />}>
      <Connections params={params} searchParams={searchParams} />
    </Suspense>
  );
}
