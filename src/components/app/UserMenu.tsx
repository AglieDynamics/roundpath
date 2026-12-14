"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { LEGAL_PAGES } from "@/lib/legal";
import s from "./app.module.css";

/** The account menu; `isStaff` adds the RoundPath review console for reviewers on the roster. */
export function UserMenu({ name, email, isStaff = false }: { name: string; email: string; isStaff?: boolean }) {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join("") || "?";

  return (
    <details className={s.menu}>
      <summary aria-label={`Account menu for ${name}`}>
        <span className={s.avatar} aria-hidden="true">
          {initials}
        </span>
      </summary>
      <div className={s.panelRight}>
        <div className={s.panelLabel}>
          <b>{name}</b>
          <br />
          {email}
        </div>
        <div className={s.divider} />
        <Link href="/account">Your account</Link>
        {isStaff ? <Link href="/review">Review queue</Link> : null}
        <Link href="/onboarding">New workspace</Link>
        <div className={s.divider} />
        {LEGAL_PAGES.map((page) => (
          <Link key={page.href} href={page.href}>
            {page.label}
          </Link>
        ))}
        <div className={s.divider} />
        <button
          type="button"
          disabled={signingOut}
          onClick={async () => {
            setSigningOut(true);
            await authClient.signOut();
            router.push("/");
            router.refresh();
          }}
        >
          {signingOut ? "Signing out…" : "Sign out"}
        </button>
      </div>
    </details>
  );
}
