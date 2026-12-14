import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";
import { Skeleton } from "@/components/ui/States";
import { accentTextColor } from "@/lib/intake/form-rules";
import { HeightReporter } from "./HeightReporter";
import s from "./apply.module.css";

type AccentStyle = CSSProperties & Record<"--form-accent" | "--form-accent-ink", string>;

/**
 * The investor's accent as CSS variables. This is the one inline style on the page: the colour
 * is the investor's choice, and the text colour on it is computed for contrast.
 */
function accentStyle(accent: string | null): AccentStyle | undefined {
  return accent ? { "--form-accent": accent, "--form-accent-ink": accentTextColor(accent) } : undefined;
}

/**
 * Page frame for the public pitch form. Hosted: a slim bar naming the investor, the accent rule
 * and a footer. Embedded (?embed=1): the form alone, reporting its height to the page around it.
 * `sharesScorecard`: the investor sends founders their deck scorecard, so the footer says who sees it.
 */
export function ApplyFrame({
  investorName,
  accent,
  embedded,
  sharesScorecard = false,
  children,
}: {
  investorName: string | null;
  accent: string | null;
  embedded: boolean;
  sharesScorecard?: boolean;
  children: ReactNode;
}) {
  const privacy = sharesScorecard
    ? "Decks and scorecards stay private to you and the investor you apply to."
    : "Decks and scorecards stay private to the investor you apply to.";
  if (embedded) {
    return (
      <div className={s.embedded} style={accentStyle(accent)}>
        <HeightReporter>
          <div className={s.rule} />
          <main className={s.main}>{children}</main>
          <footer className={s.footer}>Applications run on RoundPath. Your deck stays private to the investor.</footer>
        </HeightReporter>
      </div>
    );
  }
  return (
    <div className={s.page} style={accentStyle(accent)}>
      <div className={s.rule} />
      <header className={s.bar}>
        <Image src="/brand/mark.png" alt="" width={24} height={24} />
        <p>{investorName ? <><b>{investorName}</b> takes applications through RoundPath</> : "RoundPath"}</p>
      </header>
      <main className={s.main}>{children}</main>
      <footer className={s.footer}>Applications run on RoundPath. {privacy}</footer>
    </div>
  );
}

export function ApplySkeleton() {
  return (
    <div className={s.page} role="status" aria-label="Loading the form">
      <div className={s.rule} />
      <div className={s.bar}>
        <Skeleton height={24} width={260} />
      </div>
      <div className={s.main}>
        <div className={s.sheet}>
          <Skeleton height={34} width="70%" />
          <Skeleton height={16} width="90%" />
          <Skeleton height={220} />
          <Skeleton height={220} />
        </div>
      </div>
    </div>
  );
}
