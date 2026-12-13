"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { WorkspaceKind } from "@/lib/entitlements";
import s from "./settings.module.css";

/** Settings tabs; the pitch form, API and webhooks belong to investor workspaces only. */
export function SettingsNav({ slug, kind }: { slug: string; kind: WorkspaceKind }) {
  const pathname = usePathname();
  const base = `/w/${slug}/settings`;
  const items = [
    { href: base, label: "Workspace" },
    { href: `${base}/billing`, label: "Billing" },
    { href: `${base}/members`, label: "Members" },
    ...(kind === "investor"
      ? [
          { href: `${base}/pitch-form`, label: "Pitch form" },
          { href: `${base}/api`, label: "API" },
          { href: `${base}/webhooks`, label: "Webhooks" },
        ]
      : []),
  ];
  return (
    <nav className={s.subnav} aria-label="Settings">
      {items.map((item) => (
        <Link key={item.href} href={item.href} aria-current={pathname === item.href ? "page" : undefined}>
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
