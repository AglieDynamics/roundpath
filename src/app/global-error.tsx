"use client";

import { errorDigest } from "@/components/site/error-digest";
import { StatusPage } from "@/components/site/StatusPage";
import { Button } from "@/components/ui/Button";
import "./globals.css";

/**
 * Replaces the root layout when it fails, so it brings its own document, styles and title.
 * Fonts fall back to the system stack the tokens name.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = errorDigest(error);
  return (
    <html lang="en">
      <body>
        <title>Something went wrong · RoundPath</title>
        <StatusPage code="Error" title="Something went wrong" actions={<Button onClick={retry}>Try again</Button>}>
          <p>RoundPath couldn’t load this page. Try again in a moment.</p>
          {digest ? <p>Reference: {digest}</p> : null}
        </StatusPage>
      </body>
    </html>
  );
}
