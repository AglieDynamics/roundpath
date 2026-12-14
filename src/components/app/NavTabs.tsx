"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ScrollStrip } from "@/components/ui/ScrollStrip";
import s from "./app.module.css";

export type NavItem = {
  href: string;
  label: string;
  /** Current only on its own path, not on the paths below it. */
  exact?: boolean;
  /** Other sections (and the paths below them) this item stands for, e.g. an investor's page under Pipeline. */
  also?: readonly string[];
};

function isCurrent(item: NavItem, pathname: string): boolean {
  const within = (base: string) => pathname === base || pathname.startsWith(`${base}/`);
  if (item.also?.some(within)) return true;
  return item.exact ? pathname === item.href : within(item.href);
}

export function NavTabs({ items }: { items: readonly NavItem[] }) {
  const pathname = usePathname();
  const current = items.find((item) => isCurrent(item, pathname))?.href ?? null;
  return (
    <ScrollStrip label="Workspace" activeKey={current} className={s.navStrip} listClassName={s.nav}>
      {items.map((item) => (
        <Link key={item.href} href={item.href} aria-current={item.href === current ? "page" : undefined}>
          {item.label}
        </Link>
      ))}
    </ScrollStrip>
  );
}
