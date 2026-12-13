import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/Layout";
import { SoftWall } from "@/components/ui/SoftWall";
import { EmptyState } from "@/components/ui/States";
import { sandboxOwner } from "@/lib/api/sandbox";
import { canView } from "@/lib/entitlements";
import { countByStatus } from "@/lib/intake/applications";
import type { WorkspaceContext } from "@/lib/session";
import { ApiPreview } from "./ApiPreview";

type Page = { title: string; description: string; section: "api" | "webhooks"; wallTitle: string; wallDescription: string };

/**
 * What the API and webhook settings show instead of their content: a note for founder
 * workspaces, a pointer from a sandbox to its owner workspace, or the soft wall when the plan
 * doesn't include the API. Null when the page may render.
 */
export async function developerGate(ctx: WorkspaceContext, page: Page, baseUrl: string): Promise<ReactNode | null> {
  const header = <PageHeader title={page.title} description={page.description} />;
  if (ctx.workspace.kind !== "investor") {
    return (
      <>
        {header}
        <EmptyState title="These settings are for investor workspaces">
          The API and webhooks connect an investor’s own tools to their deal flow. Founder workspaces don’t need them.
        </EmptyState>
      </>
    );
  }
  const owner = await sandboxOwner(ctx.workspace.id);
  if (owner) {
    return (
      <>
        {header}
        <EmptyState
          title="This is a sandbox"
          actions={<ButtonLink href={`/w/${owner.slug}/settings/${page.section}`}>Open {owner.name} settings</ButtonLink>}
        >
          Keys and webhooks for the sandbox are managed from the workspace it belongs to.
        </EmptyState>
      </>
    );
  }
  if (!canView(ctx.access, "api")) {
    const counts = await countByStatus(ctx.workspace.id);
    const applications = Object.values(counts).reduce((sum, n) => sum + n, 0);
    return (
      <>
        {header}
        <SoftWall
          ctx={ctx}
          feature="api"
          title={page.wallTitle}
          description={page.wallDescription}
          preview={<ApiPreview workspaceName={ctx.workspace.name} applications={applications} baseUrl={baseUrl} />}
        />
      </>
    );
  }
  return null;
}
