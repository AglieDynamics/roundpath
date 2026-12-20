"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ScrollStrip } from "@/components/ui/ScrollStrip";
import type { WorkspaceKind } from "@/lib/entitlements";
import s from "./settings.module.css";

/**
 * Settings tabs. Mailbox connections belong to founder workspaces; the pitch form, API,
 * webhooks and HubSpot to investor workspaces. Integration tabs show only once the
 * deployment has the provider's keys (`integrations`).
 */
export function SettingsNav({
  slug,
  kind,
  integrations,
}: {
  slug: string;
  kind: WorkspaceKind;
  integrations: { mailbox: boolean; hubspot: boolean };
}) {
  const pathname = usePathname();
  const base = `/w/${slug}/settings`;
  const items = [
    { href: base, label: "Workspace" },
    { href: `${base}/billing`, label: "Billing" },
    { href: `${base}/members`, label: "Members" },
    ...(kind === "founder" && integrations.mailbox ? [{ href: `${base}/connections`, label: "Connections" }] : []),
    ...(kind === "investor"
      ? [
          { href: `${base}/pitch-form`, label: "Pitch form" },
          { href: `${base}/api`, label: "API" },
          { href: `${base}/webhooks`, label: "Webhooks" },
          ...(integrations.hubspot ? [{ href: `${base}/hubspot`, label: "HubSpot" }] : []),
        ]
      : []),
  ];
  return (
    <ScrollStrip label="Settings" activeKey={pathname} className={s.subnavStrip} listClassName={s.subnav}>
      {items.map((item) => (
        <Link key={item.href} href={item.href} aria-current={pathname === item.href ? "page" : undefined}>
          {item.label}
        </Link>
      ))}
    </ScrollStrip>
  );
}
