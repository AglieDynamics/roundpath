import Link from "next/link";
import { Suspense } from "react";
import { ButtonLink } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/States";
import { getCurrentUser } from "@/lib/session";
import { SiteHeaderBar } from "./SiteHeaderBar";
import s from "./site.module.css";

/** Sign in and sign up, or a way back into the app; reads the session, so it renders inside Suspense. */
async function AccountLink() {
  const user = await getCurrentUser();
  if (user) {
    return (
      <ButtonLink href="/app" variant="secondary" size="small">
        Open workspace
      </ButtonLink>
    );
  }
  return (
    <>
      <Link href="/sign-in" className={s.signIn}>
        Sign in
      </Link>
      <ButtonLink href="/sign-up?next=%2Fapp" size="small">
        Create a free account
      </ButtonLink>
    </>
  );
}

export function SiteHeader() {
  return (
    <SiteHeaderBar
      account={
        <Suspense fallback={<Skeleton height={40} width={120} />}>
          <AccountLink />
        </Suspense>
      }
    />
  );
}
