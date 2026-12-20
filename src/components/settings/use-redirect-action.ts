"use client";

import { useEffect, useState, useTransition } from "react";
import type { ActionResult } from "@/lib/action-result";

type Failure = Extract<ActionResult, { ok: false }>;

/**
 * Runs a server action that returns a Stripe URL, then leaves for it. Stays busy until the
 * browser navigates, and resets if the person comes back with the back button.
 */
export function useRedirectAction() {
  const [pending, start] = useTransition();
  const [redirecting, setRedirecting] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setRedirecting(false);
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  const run = (action: () => Promise<ActionResult<{ url: string }>>) =>
    start(async () => {
      const result = await action();
      if (!result.ok) {
        setFailure(result);
        return;
      }
      setFailure(null);
      setRedirecting(true);
      window.location.assign(result.data.url);
    });

  return { busy: pending || redirecting, failure, run };
}
