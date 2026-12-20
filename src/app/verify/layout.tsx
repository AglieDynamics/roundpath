import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Report verification",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/** Verification pages for shared reports: no app chrome, not indexed. */
export default function VerifyLayout({ children }: LayoutProps<"/verify">) {
  return children;
}
