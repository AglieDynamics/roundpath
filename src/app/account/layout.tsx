import Image from "next/image";
import Link from "next/link";
import { AccountNav } from "@/components/account/AccountNav";
import a from "@/components/account/account.module.css";
import app from "@/components/app/app.module.css";
import { ButtonLink } from "@/components/ui/Button";

/** Account pages sit outside any workspace, with the same top bar as the app. */
export default function AccountLayout({ children }: LayoutProps<"/account">) {
  return (
    <>
      <header className={app.topbar}>
        <div className={`wrap ${app.topRow}`}>
          <Link href="/app" className={app.mark} aria-label="Back to your workspaces">
            <Image src="/brand/mark.png" alt="" width={28} height={28} />
          </Link>
          <span className={a.title}>Account</span>
          <div className={app.right}>
            <ButtonLink href="/app" variant="secondary">
              Your workspaces
            </ButtonLink>
          </div>
        </div>
        <div className={`wrap ${app.navRow}`}>
          <AccountNav />
        </div>
      </header>
      <main className={`wrap ${app.main}`}>
        <div className={a.column}>{children}</div>
      </main>
    </>
  );
}
