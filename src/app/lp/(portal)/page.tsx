import type { Metadata } from "next";
import { Suspense } from "react";
import { PortalFund } from "@/components/lp/PortalFund";
import { PageHeader, Stack } from "@/components/ui/Layout";
import { EmptyState, PageSkeleton } from "@/components/ui/States";
import { isoDate } from "@/lib/format";
import { loadPortal } from "@/lib/lp/portal";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "LP portal", robots: { index: false, follow: false } };

async function Portal() {
  const user = await requireUser("/lp");
  const today = isoDate(new Date());
  const funds = await loadPortal(user.id, today);

  return (
    <Stack>
      <PageHeader
        title="Your investments"
        description={`Signed in as ${user.email}. Each fund shares only your own capital account, statements, letters and notices.`}
      />
      {funds.length === 0 ? (
        <EmptyState title="No funds linked yet">
          When a fund invites you to their LP portal, open the link in their email while signed in as {user.email}. Their documents for you
          then appear here.
        </EmptyState>
      ) : (
        funds.map((fund) => <PortalFund key={fund.lpId} fund={fund} today={today} />)
      )}
    </Stack>
  );
}

export default function PortalPage() {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <Portal />
    </Suspense>
  );
}
