"use client";

import { useEffect, useState } from "react";
import { ProviderIcon } from "@/components/auth/ProviderIcon";
import { SOCIAL_PROVIDER_LABEL } from "@/components/auth/social-sign-in";
import { Button } from "@/components/ui/Button";
import { MAILBOX_LABEL, type MailProvider } from "@/lib/integrations/mail/providers";
import s from "./mail.module.css";

/**
 * Starts the provider's consent screen. A plain form POST to the start route, not a server
 * action: the route answers with a redirect to Google or Microsoft and sets the flow's cookie.
 */
export function ConnectMailboxButton({
  slug,
  provider,
  label,
  variant = "primary",
  disabled = false,
}: {
  slug: string;
  provider: MailProvider;
  /** Defaults to "Connect Gmail" / "Connect Outlook". */
  label?: string;
  variant?: "primary" | "secondary";
  disabled?: boolean;
}) {
  const [leaving, setLeaving] = useState(false);
  const mailbox = MAILBOX_LABEL[provider];
  useEffect(() => {
    // Coming back with the browser's Back button restores the page as it was left: busy.
    const reset = (event: PageTransitionEvent) => {
      if (event.persisted) setLeaving(false);
    };
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);
  return (
    <form method="post" action={`/api/integrations/${provider}/start`} onSubmit={() => setLeaving(true)}>
      <input type="hidden" name="workspace" value={slug} />
      <Button type="submit" variant={variant} className={s.connect} disabled={disabled || leaving} aria-busy={leaving}>
        <ProviderIcon provider={provider} />
        {leaving ? `Opening ${SOCIAL_PROVIDER_LABEL[provider]}…` : (label ?? `Connect ${mailbox}`)}
      </Button>
    </form>
  );
}
