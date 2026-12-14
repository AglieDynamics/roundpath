import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ApplyForm } from "@/components/intake/apply/ApplyForm";
import { ApplyFrame, ApplySkeleton } from "@/components/intake/apply/ApplyFrame";
import s from "@/components/intake/apply/apply.module.css";
import { getCountryData } from "@/lib/intake/countries";
import { findPublicForm } from "@/lib/intake/forms";

export async function generateMetadata({ params }: PageProps<"/apply/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const form = await findPublicForm(slug);
  if (!form) return { title: "Application form", robots: { index: false, follow: false } };
  return { title: form.title, description: form.intro ?? `Send your company to ${form.investorName}.` };
}

async function Apply({ params, searchParams }: Pick<PageProps<"/apply/[slug]">, "params" | "searchParams">) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const form = await findPublicForm(slug);
  if (!form) notFound();
  const { countries } = await getCountryData();
  const embedded = query.embed === "1";

  // A framed form needs Investor Fund; on other plans the frame only links to the hosted form.
  if (embedded && !form.embedAllowed) {
    return (
      <ApplyFrame investorName={form.investorName} accent={form.accentColor} embedded>
        <div className={`${s.sheet} ${s.missing}`}>
          <h1>{form.title}</h1>
          <p>
            <a href={`/apply/${form.slug}`} target="_blank" rel="noopener">
              Open the application form for {form.investorName}
            </a>
          </p>
        </div>
      </ApplyFrame>
    );
  }

  return (
    <ApplyFrame investorName={form.investorName} accent={form.accentColor} embedded={embedded} sharesScorecard={form.sharesScorecard}>
      <div className={s.sheet}>
        <header className={s.head}>
          {form.logo ? (
            // Served by our own route with a year-long cache; the investor's image has no fixed size, so it isn't resized.
            <Image className={s.logo} src={form.logo.url} alt={form.investorName} width={200} height={56} unoptimized loading="eager" />
          ) : null}
          <p className={s.investor}>{form.investorName}</p>
          <h1>{form.title}</h1>
          {form.intro ? <p className={s.intro}>{form.intro}</p> : null}
        </header>
        <ApplyForm
          slug={form.slug}
          investorName={form.investorName}
          questions={form.questions}
          countries={countries}
          sharesScorecard={form.sharesScorecard}
        />
      </div>
    </ApplyFrame>
  );
}

export default function ApplyPage({ params, searchParams }: PageProps<"/apply/[slug]">) {
  return (
    <Suspense fallback={<ApplySkeleton />}>
      <Apply params={params} searchParams={searchParams} />
    </Suspense>
  );
}
