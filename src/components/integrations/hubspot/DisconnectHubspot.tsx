"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { disconnectHubspotAction } from "@/app/(app)/w/[slug]/settings/hubspot/actions";
import settings from "@/components/settings/settings.module.css";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Alert } from "@/components/ui/States";
import { hubspotSettingsPath } from "@/lib/integrations/hubspot/oauth-state";

/** Owner control, on any plan: confirms, then revokes access and removes the connection. Data in HubSpot stays. */
export function DisconnectHubspot({ slug, accountLabel }: { slug: string; accountLabel: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const close = () => {
    setOpen(false);
    setError(null);
  };

  return (
    <>
      <Button variant="ghost" onClick={() => setOpen(true)}>
        Disconnect
      </Button>
      <Dialog open={open} onClose={close} title="Disconnect HubSpot?">
        <div className={settings.formStack}>
          <p>
            RoundPath stops sending deals to {accountLabel} and gives up its access. Companies, deals and contacts already in
            HubSpot stay there.
          </p>
          <p>If you connect again later, deals are sent as new HubSpot deals.</p>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className={settings.dialogActions}>
            <Button variant="secondary" onClick={close}>
              Keep connected
            </Button>
            <Button
              variant="danger"
              disabled={pending}
              aria-busy={pending}
              onClick={() =>
                start(async () => {
                  const result = await disconnectHubspotAction(slug);
                  if (!result.ok) {
                    setError(result.error);
                    return;
                  }
                  close();
                  router.replace(hubspotSettingsPath(slug, result.data.revoked ? "disconnected" : "disconnect_unconfirmed"));
                })
              }
            >
              {pending ? "Disconnecting…" : "Disconnect HubSpot"}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
