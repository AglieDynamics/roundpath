"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import s from "./settings.module.css";

export function SettingsNav({ slug }: { slug: string }) {
  const pathname = usePathname();
  const base = `/w/${slug}/settings`;
  const items = [
    { href: base, label: "Workspace" },
    { href: `${base}/billing`, label: "Billing" },
    { href: `${base}/members`, label: "Members" },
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
