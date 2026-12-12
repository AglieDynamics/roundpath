import type { Metadata } from "next";
import { Suspense } from "react";
import s from "@/components/account/account.module.css";
import { ProfileForm } from "@/components/account/ProfileForm";
import { Card, PageHeader, Stack } from "@/components/ui/Layout";
import { PageSkeleton } from "@/components/ui/States";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Your account" };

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
      </Stack>
    </>
  );
}

export default function AccountPage() {
  return (
    <Suspense fallback={<PageSkeleton blocks={2} />}>
      <Profile />
    </Suspense>
  );
}
