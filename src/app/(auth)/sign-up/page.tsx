import type { Metadata } from "next";
import { Suspense } from "react";
import { SignUpForm } from "@/components/auth/AuthForms";
import { AuthSkeleton } from "@/components/auth/AuthSkeleton";
import { socialSignInProviders } from "@/lib/auth";

export const metadata: Metadata = { title: "Create your account" };

export default function Page() {
  return (
    <Suspense fallback={<AuthSkeleton />}>
      <SignUpForm providers={socialSignInProviders()} />
    </Suspense>
  );
}
