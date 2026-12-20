import type { Metadata } from "next";
import { Suspense } from "react";
import { PasswordForm } from "@/components/account/PasswordForm";
import { TwoFactorSettings } from "@/components/account/TwoFactorSettings";
import { Card, PageHeader, Stack } from "@/components/ui/Layout";
import { PageSkeleton } from "@/components/ui/States";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Security" };

async function Security() {
  const user = await requireUser("/account/security");
  return (
    <>
      <PageHeader title="Security" description="Your password and two-factor sign-in." />
      <Stack>
        <Card title="Password">
          <PasswordForm />
        </Card>
        <Card title="Two-factor sign-in">
          <TwoFactorSettings enabled={user.twoFactorEnabled} />
        </Card>
      </Stack>
    </>
  );
}

export default function SecurityPage() {
  return (
    <Suspense fallback={<PageSkeleton blocks={2} />}>
      <Security />
    </Suspense>
  );
}
