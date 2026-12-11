"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import s from "./app.module.css";

export type NavItem = { href: string; label: string; exact?: boolean };

export function NavTabs({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  return (
    <nav className={s.nav} aria-label="Workspace">
      {items.map((item) => {
        const active = item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
