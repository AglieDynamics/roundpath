import type { Metadata } from "next";
import { Suspense } from "react";
import { SignUpForm } from "@/components/auth/AuthForms";
import { AuthSkeleton } from "@/components/auth/AuthSkeleton";

export const metadata: Metadata = { title: "Create your account" };

export default function Page() {
  return (
    <Suspense fallback={<AuthSkeleton />}>
      <SignUpForm />
    </Suspense>
  );
}
