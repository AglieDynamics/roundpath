import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Data room",
  robots: { index: false, follow: false },
  // The slug is the capability: never send it to other sites (including the storage host).
  referrer: "no-referrer",
};

/** Public data rooms: no app chrome, and nothing here is indexed or leaks its URL. */
export default function RoomLayout({ children }: LayoutProps<"/room">) {
  return children;
}
