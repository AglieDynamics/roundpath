import Image from "next/image";
import Link from "next/link";
import s from "@/components/auth/auth.module.css";

/** Portal invite acceptance uses the same centred card as sign-in, outside any workspace. */
export default function PortalInviteLayout({ children }: LayoutProps<"/lp/invite">) {
  return (
    <main className={s.page}>
      <div className={s.box}>
        <Link href="/" className={s.logo} aria-label="RoundPath.tech home">
          <Image src="/brand/mark.png" alt="" width={32} height={32} priority />
          <span>
            RoundPath<span className={s.tech}>.tech</span>
          </span>
        </Link>
        {children}
      </div>
    </main>
  );
}
