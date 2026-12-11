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
      <ul>
        {list.map((w) => (
          <li key={w.id}>
            <Link href={`/w/${w.slug}`}>{w.name}</Link>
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
