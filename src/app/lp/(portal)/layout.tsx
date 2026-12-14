import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import app from "@/components/app/app.module.css";
import { UserMenu } from "@/components/app/UserMenu";
import s from "@/components/lp/lp.module.css";
import { Skeleton } from "@/components/ui/States";
import { getCurrentUser } from "@/lib/session";

async function PortalUser() {
  const user = await getCurrentUser();
  return user ? <UserMenu name={user.name} email={user.email} /> : null;
}

/** The LP portal sits outside any workspace, with the app's top bar. */
export default function PortalLayout({ children }: LayoutProps<"/lp">) {
  return (
    <>
      <header className={app.topbar}>
        <div className={`wrap ${app.topRow}`}>
          <Link href="/lp" className={app.mark} aria-label="LP portal home">
            <Image src="/brand/mark.png" alt="" width={28} height={28} />
          </Link>
          <span className={s.portalTitle}>LP portal</span>
          <div className={app.right}>
            <Suspense fallback={<Skeleton height={36} width={36} />}>
              <PortalUser />
            </Suspense>
          </div>
        </div>
      </header>
      <main className={`wrap ${app.main}`}>{children}</main>
    </>
  );
}
