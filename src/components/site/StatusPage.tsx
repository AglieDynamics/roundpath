import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import s from "./status.module.css";

/**
 * A full-page message for the app's not-found and error screens: the mark, a short title,
 * one line of help and the ways forward. No session or data, so it renders anywhere.
 */
export function StatusPage({
  code,
  title,
  children,
  actions,
}: {
  code: string;
  title: string;
  children: ReactNode;
  actions: ReactNode;
}) {
  return (
    <main className={s.page}>
      <div className={s.panel}>
        <Link href="/" className={s.logo} aria-label="RoundPath.tech home">
          <Image src="/brand/mark.png" alt="" width={32} height={32} />
          <span>
            RoundPath<span className={s.tech}>.tech</span>
          </span>
        </Link>
        <p className={s.code}>{code}</p>
        <h1>{title}</h1>
        <div className={s.text}>{children}</div>
        <div className={s.actions}>{actions}</div>
      </div>
    </main>
  );
}
