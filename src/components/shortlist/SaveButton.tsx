"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { setShortlistedAction } from "@/app/(site)/actions";
import { Button, ButtonLink } from "@/components/ui/Button";
import s from "./shortlist.module.css";

function BookmarkIcon({ filled }: { filled: boolean }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 3h12v18l-6-4.5L6 21z" />
    </svg>
  );
}

/**
 * Saves an investor to the shortlist. Signed-out visitors get a link to sign in that brings
 * them back to the same page.
 */
export function SaveButton({
  investorId,
  investorName,
  saved,
  signInHref,
}: {
  investorId: string;
  investorName: string;
  saved: boolean;
  /** Set when signed out. */
  signInHref: string | null;
}) {
  const [optimisticSaved, setOptimisticSaved] = useOptimistic(saved);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (signInHref) {
    return (
      <ButtonLink href={signInHref} variant="secondary" size="small">
        <BookmarkIcon filled={false} />
        Save<span className="visually-hidden">: sign in to save {investorName}</span>
      </ButtonLink>
    );
  }

  const toggle = () => {
    const next = !optimisticSaved;
    setError(null);
    startTransition(async () => {
      setOptimisticSaved(next);
      const result = await setShortlistedAction({ investorId, saved: next });
      if (!result.ok) setError(result.error);
    });
  };

  return (
    <span className={s.save}>
      <Button
        variant={optimisticSaved ? "primary" : "secondary"}
        size="small"
        aria-pressed={optimisticSaved}
        aria-busy={pending}
        onClick={toggle}
      >
        <BookmarkIcon filled={optimisticSaved} />
        {optimisticSaved ? "Saved" : "Save"}
        <span className="visually-hidden">: {investorName}</span>
      </Button>
      {error ? (
        <span className={s.saveError} role="alert">
          {error} <Link href="/shortlist">Open shortlist</Link>
        </span>
      ) : null}
    </span>
  );
}
