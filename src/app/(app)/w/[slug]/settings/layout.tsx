import { Suspense } from "react";
import { SettingsNav } from "@/components/settings/SettingsNav";
import s from "@/components/settings/settings.module.css";
import { Skeleton } from "@/components/ui/States";
import { isHubspotConfigured } from "@/lib/integrations/hubspot/api";
import { configuredMailProviders } from "@/lib/integrations/mail/clients";
import { requireWorkspace } from "@/lib/session";

async function Nav({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  const integrations = { mailbox: configuredMailProviders().length > 0, hubspot: isHubspotConfigured() };
  return <SettingsNav slug={slug} kind={ctx.workspace.kind} integrations={integrations} />;
}

export default function SettingsLayout({ children, params }: LayoutProps<"/w/[slug]/settings">) {
  return (
    <>
      <Suspense
        fallback={
          <div className={s.subnavSkeleton}>
            <Skeleton height={44} width={300} />
          </div>
        }
      >
        <Nav params={params} />
      </Suspense>
      {children}
    </>
  );
}
