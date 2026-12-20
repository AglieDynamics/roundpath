"use client";

import { SegmentError } from "@/components/settings/SegmentError";

export default function AccountError({ error, retry }: { error: unknown; retry: () => void }) {
  return <SegmentError error={error} retry={retry} title="We couldn’t load your account" />;
}
