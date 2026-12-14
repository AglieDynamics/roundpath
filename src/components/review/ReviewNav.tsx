"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import app from "@/components/app/app.module.css";
import { ScrollStrip } from "@/components/ui/ScrollStrip";

export type ReviewNavItem = { href: string; label: string };

/** The console's sections. The queue owns its order pages, so it stays current on them. */
export function ReviewNav({ items }: { items: readonly ReviewNavItem[] }) {
  const pathname = usePathname();
  const isCurrent = (href: string) =>
    href === "/review" ? pathname === "/review" || pathname.startsWith("/review/orders/") : pathname === href || pathname.startsWith(`${href}/`);
  const current = items.find((item) => isCurrent(item.href))?.href ?? null;
  return (
    <ScrollStrip label="Review console" activeKey={current} className={app.navStrip} listClassName={app.nav}>
      {items.map((item) => (
        <Link key={item.href} href={item.href} aria-current={item.href === current ? "page" : undefined}>
          {item.label}
        </Link>
      ))}
    </ScrollStrip>
  );
}
