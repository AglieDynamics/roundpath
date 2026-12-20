import type { Metadata } from "next";
import { Suspense } from "react";
import { SignInForm } from "@/components/auth/AuthForms";
import { AuthSkeleton } from "@/components/auth/AuthSkeleton";
import { socialSignInProviders } from "@/lib/auth";

export const metadata: Metadata = { title: "Sign in" };

export default function Page() {
  return (
    <Suspense fallback={<AuthSkeleton />}>
      <SignInForm providers={socialSignInProviders()} />
    </Suspense>
  );
}
