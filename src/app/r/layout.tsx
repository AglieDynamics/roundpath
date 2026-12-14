import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Evaluation report",
  robots: { index: false, follow: false },
  // The slug is the capability: never send it to other sites.
  referrer: "no-referrer",
};

/** Shared evaluation reports: no app chrome, and nothing here is indexed or leaks its URL. */
export default function SharedReportLayout({ children }: LayoutProps<"/r">) {
  return children;
}
