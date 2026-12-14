import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import s from "@/components/app/app.module.css";
import { OnboardingForm } from "@/components/app/OnboardingForm";
import { Card } from "@/components/ui/Layout";
import { PageSkeleton } from "@/components/ui/States";
import { listWorkspaces, requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Set up your workspace" };

async function ExistingWorkspaces() {
  const user = await requireUser("/onboarding");
  const list = await listWorkspaces(user.id);
  if (list.length === 0) return null;
  return (
    <Card title="Your workspaces">
      <ul className={s.workspaceList}>
        {list.map((w) => (
          <li key={w.id}>
            <Link href={`/w/${w.slug}`}>
              <span className={s.workspaceListName}>{w.name}</span>
              <span className={s.kind}>{w.kind === "founder" ? "Raise" : "Portfolio"}</span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m9 6 6 6-6 6" />
              </svg>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default function OnboardingPage() {
  return (
    <main className={s.onboard}>
      <div>
        <h1>Set up your workspace</h1>
        <p className={s.lead}>
          A workspace holds your team’s pipeline and documents. You can invite colleagues once it’s created.
        </p>
      </div>
      <Suspense fallback={<PageSkeleton blocks={1} />}>
        <ExistingWorkspaces />
      </Suspense>
      <OnboardingForm />
    </main>
  );
}
