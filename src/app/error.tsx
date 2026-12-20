"use client";

import { errorDigest } from "@/components/site/error-digest";
import { StatusPage } from "@/components/site/StatusPage";
import { Button, ButtonLink } from "@/components/ui/Button";

/** Last-resort screen for errors no closer error boundary caught. The server has logged the details. */
export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = errorDigest(error);
  return (
    <StatusPage
      code="Error"
      title="Something went wrong"
      actions={
        <>
          <Button onClick={retry}>Try again</Button>
          <ButtonLink href="/" variant="secondary">
            Go to the home page
          </ButtonLink>
        </>
      }
    >
      <p>This is usually brief. Try again in a moment.</p>
      {digest ? <p>Reference: {digest}</p> : null}
    </StatusPage>
  );
}
