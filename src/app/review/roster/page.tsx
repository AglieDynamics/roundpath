import type { Metadata } from "next";
import { Suspense } from "react";
import { AddReviewerForm } from "@/components/review/RosterForms";
import { RosterTable } from "@/components/review/RosterTable";
import { Card, PageHeader, Stack } from "@/components/ui/Layout";
import { PageSkeleton } from "@/components/ui/States";
import { requireStaff } from "@/lib/review/access";
import { listRoster } from "@/lib/review/roster";

export const metadata: Metadata = { title: "Reviewer roster" };

async function Roster() {
  const staff = await requireStaff("/review/roster");
  // Never empty: the viewer is on it.
  const members = await listRoster();
  return (
    <Stack>
      <PageHeader
        title="Reviewer roster"
        description={
          staff.isLead
            ? "Each gate is assigned to a named person here, by role. Deactivate people who leave; gates they signed keep their name."
            : "The named reviewers who can be assigned gates. Leads manage the roster."
        }
      />
      {staff.isLead ? (
        <Card title="Add a reviewer">
          <AddReviewerForm />
        </Card>
      ) : null}
      <RosterTable members={members} canManage={staff.isLead} viewerId={staff.user.id} />
    </Stack>
  );
}

export default function RosterPage() {
  return (
    <Suspense fallback={<PageSkeleton blocks={3} />}>
      <Roster />
    </Suspense>
  );
}
