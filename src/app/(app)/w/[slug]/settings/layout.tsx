import { Suspense } from "react";
import { SettingsNav } from "@/components/settings/SettingsNav";
import s from "@/components/settings/settings.module.css";
import { Skeleton } from "@/components/ui/States";

async function Nav({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <SettingsNav slug={slug} />;
}

export default function SettingsLayout({ children, params }: LayoutProps<"/w/[slug]/settings">) {
  return (
    <>
      <Suspense
        fallback={
          <div className={s.subnavSkeleton}>
            <Skeleton height={44} width={300} />
          </div>
        }
      >
        <Nav params={params} />
      </Suspense>
      {children}
    </>
  );
}
