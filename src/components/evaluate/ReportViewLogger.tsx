"use client";

import { useEffect, useRef } from "react";
import { recordReportViewAction } from "@/app/r/[slug]/actions";

/**
 * Logs one view of a shared report when the page opens. Views need the visitor cookie, which
 * only a server action can set, so this runs after the page renders. Renders nothing.
 */
export function ReportViewLogger({ slug }: { slug: string }) {
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    void recordReportViewAction(slug);
  }, [slug]);
  return null;
}
