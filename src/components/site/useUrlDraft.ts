"use client";

import { useEffect, useRef, useState } from "react";
import { useUrlTransition } from "./UrlTransition";

/**
 * Form state that lives in the URL. The form edits a local draft; each change replaces the
 * URL with the draft's canonical query (after `delay` ms for typing), and the server renders
 * the results. When the page renders a URL this form didn't ask for (a link, Back, a chip
 * elsewhere), the draft resets to it.
 */
export function useUrlDraft<D>({
  path,
  query,
  draftFromProps,
  toQuery,
  onCommit,
}: {
  path: string;
  /** Canonical query string of the URL the page was rendered for. */
  query: string;
  draftFromProps: () => D;
  /** Canonical query string for a draft; equal drafts must give equal strings. */
  toQuery: (draft: D) => string;
  /** Runs after each URL change the form makes. */
  onCommit?: (draft: D) => void;
}) {
  const { replace } = useUrlTransition();
  const [draft, setDraft] = useState(draftFromProps);
  const [rendered, setRendered] = useState(query);
  const [requested, setRequested] = useState(query);
  if (query !== rendered) {
    setRendered(query);
    if (query !== requested) {
      setRequested(query);
      setDraft(draftFromProps());
    }
  }

  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const apply = (next: D, delay = 0) => {
    setDraft(next);
    window.clearTimeout(timer.current);
    const commit = () => {
      const nextQuery = toQuery(next);
      if (nextQuery === requested) return;
      setRequested(nextQuery);
      replace(nextQuery ? `${path}?${nextQuery}` : path);
      onCommit?.(next);
    };
    if (delay > 0) timer.current = window.setTimeout(commit, delay);
    else commit();
  };

  return { draft, apply };
}
