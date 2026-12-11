import type { Metadata } from "next";
import { Suspense } from "react";
import { TwoFactorForm } from "@/components/auth/AuthForms";
import { AuthSkeleton } from "@/components/auth/AuthSkeleton";

export const metadata: Metadata = { title: "Two-factor check" };

export default function Page() {
  return (
    <Suspense fallback={<AuthSkeleton />}>
      <TwoFactorForm />
    </Suspense>
  );
}
