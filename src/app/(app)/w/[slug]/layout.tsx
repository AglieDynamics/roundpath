import { Suspense } from "react";
import s from "@/components/app/app.module.css";
import { WorkspaceTopbar } from "@/components/app/WorkspaceTopbar";
import { Skeleton } from "@/components/ui/States";

async function Topbar({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <WorkspaceTopbar slug={slug} />;
}

export default function WorkspaceLayout({ children, params }: LayoutProps<"/w/[slug]">) {
  return (
    <>
      <header className={s.topbar}>
        <Suspense
          fallback={
            <>
              <div className={`wrap ${s.topRow}`}>
                <Skeleton height={28} width={220} />
              </div>
              <div className={`wrap ${s.navRow}`}>
                <Skeleton height={40} width="min(640px, 100%)" />
              </div>
            </>
          }
        >
          <Topbar params={params} />
        </Suspense>
      </header>
      <main className={`wrap ${s.main}`}>{children}</main>
    </>
  );
}
