"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { HUBSPOT_START_PATH } from "@/lib/integrations/hubspot/config";

/**
 * Starts the OAuth flow. A plain same-origin POST to the start route (not a server action),
 * because the answer is a redirect to HubSpot's install page.
 */
export function ConnectHubspotButton({
  slug,
  label,
  variant = "primary",
  disabled = false,
}: {
  slug: string;
  label: string;
  variant?: "primary" | "secondary";
  disabled?: boolean;
}) {
  const [opening, setOpening] = useState(false);

  // Coming back with the browser's Back button restores this page from cache: enable the button again.
  useEffect(() => {
    const reset = (event: PageTransitionEvent) => {
      if (event.persisted) setOpening(false);
    };
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  return (
    <form method="post" action={HUBSPOT_START_PATH} onSubmit={() => setOpening(true)}>
      <input type="hidden" name="workspace" value={slug} />
      <Button type="submit" variant={variant} disabled={disabled || opening} aria-busy={opening}>
        {opening ? "Opening HubSpot…" : label}
      </Button>
    </form>
  );
}
