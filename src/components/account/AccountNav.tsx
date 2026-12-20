"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import app from "@/components/app/app.module.css";
import { ScrollStrip } from "@/components/ui/ScrollStrip";

const ITEMS = [
  { href: "/account", label: "Profile" },
  { href: "/account/security", label: "Security" },
] as const;

export function AccountNav() {
  const pathname = usePathname();
  return (
    <ScrollStrip label="Account" activeKey={pathname} className={app.navStrip} listClassName={app.nav}>
      {ITEMS.map((item) => (
        <Link key={item.href} href={item.href} aria-current={pathname === item.href ? "page" : undefined}>
          {item.label}
        </Link>
      ))}
    </ScrollStrip>
  );
}
