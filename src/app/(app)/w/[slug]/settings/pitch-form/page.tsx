import type { Metadata } from "next";
import { Suspense } from "react";
import { FormPreview } from "@/components/intake/form-settings/FormPreview";
import { LogoUpload } from "@/components/intake/form-settings/LogoUpload";
import { PitchFormSettingsForm, type PitchFormInitial } from "@/components/intake/form-settings/PitchFormSettingsForm";
import { ShareLinks } from "@/components/intake/form-settings/ShareLinks";
import { ButtonLink } from "@/components/ui/Button";
import { Card, PageHeader, Stack } from "@/components/ui/Layout";
import { ReadOnlyBanner, SoftWall } from "@/components/ui/SoftWall";
import { EmptyState, PageSkeleton } from "@/components/ui/States";
import { canUse, canView } from "@/lib/entitlements";
import { env } from "@/lib/env";
import { isFormSlug } from "@/lib/intake/form-rules";
import { loadPitchForm } from "@/lib/intake/forms";
import { loadFormLogo } from "@/lib/intake/logo";
import { hasRole, requireWorkspace } from "@/lib/session";
import { slugify } from "@/lib/slug";

export const metadata: Metadata = { title: "Pitch form" };

const DESCRIPTION = "Founders apply through your own link. Every application is checked, scored against your thesis and lands in Applications.";

async function PitchFormSettings({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);

  if (ctx.workspace.kind !== "investor") {
    return (
      <>
        <PageHeader title="Pitch form" />
        <EmptyState title="Pitch forms are for investor workspaces" actions={<ButtonLink href="/onboarding">Create an investor workspace</ButtonLink>}>
          Investors take applications through a pitch form. Your founder workspace sends applications instead: log them in Submissions.
        </EmptyState>
      </>
    );
  }

  const [form, logo] = await Promise.all([loadPitchForm(ctx.workspace.id), loadFormLogo(ctx.workspace.id)]);
  const appUrl = env.APP_URL;
  const name = ctx.workspace.name;
  const defaultSlug = isFormSlug(ctx.workspace.slug) ? ctx.workspace.slug : slugify(name);

  if (!canView(ctx.access, "hosted_form")) {
    return (
      <>
        <PageHeader title="Pitch form" description={DESCRIPTION} />
        <SoftWall
          ctx={ctx}
          feature="hosted_form"
          title="Take applications on your own link"
          description="A hosted pitch form with deck upload, checks on every application and a fit score against your thesis."
          preview={<FormPreview investorName={name} link={`${appUrl}/apply/${form?.slug ?? defaultSlug}`} />}
        />
      </>
    );
  }

  const locked = !canUse(ctx.access, "hosted_form")
    ? "The workspace is read-only, so the form can’t change."
    : !hasRole(ctx, "member")
      ? "Viewers can’t change the form. Ask an owner for member access."
      : null;
  const initial: PitchFormInitial = {
    slug: form?.slug ?? defaultSlug,
    title: form?.title ?? `Apply to ${name}`,
    intro: form?.intro ?? "",
    accentColor: form?.accentColor ?? "",
    questions: form?.questions ?? [],
    shareScorecardWithFounder: form?.shareScorecardWithFounder ?? false,
    active: form?.active ?? true,
  };

  return (
    <Stack>
      <PageHeader title="Pitch form" description={DESCRIPTION} />
      <ReadOnlyBanner ctx={ctx} feature="hosted_form" />
      {form ? (
        <Card title="Share your form">
          <ShareLinks
            appUrl={appUrl}
            formSlug={form.slug}
            investorName={name}
            active={form.active}
            embedAllowed={canView(ctx.access, "embed_form")}
          />
        </Card>
      ) : (
        <EmptyState title="Your form isn’t live yet">Check the settings below and save. Your link works as soon as you do.</EmptyState>
      )}
      <Card title="Logo">
        {form ? (
          <LogoUpload slug={slug} investorName={name} logo={logo} locked={locked} />
        ) : (
          <p>Save the form settings below first, then add your logo.</p>
        )}
      </Card>
      <Card title="Form settings">
        <PitchFormSettingsForm slug={slug} appUrl={appUrl} investorName={name} initial={initial} locked={locked} />
      </Card>
    </Stack>
  );
}

export default function PitchFormPage({ params }: PageProps<"/w/[slug]/settings/pitch-form">) {
  return (
    <Suspense fallback={<PageSkeleton blocks={2} />}>
      <PitchFormSettings params={params} />
    </Suspense>
  );
}
