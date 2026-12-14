"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import app from "@/components/app/app.module.css";

export type ReviewNavItem = { href: string; label: string };

/** The console's sections. The queue owns its order pages, so it stays current on them. */
export function ReviewNav({ items }: { items: readonly ReviewNavItem[] }) {
  const pathname = usePathname();
  return (
    <nav className={app.nav} aria-label="Review console">
      {items.map((item) => {
        const active =
          item.href === "/review"
            ? pathname === "/review" || pathname.startsWith("/review/orders/")
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
