import type { Metadata } from "next";
import { StatusPage } from "@/components/site/StatusPage";
import { ButtonLink } from "@/components/ui/Button";

export const metadata: Metadata = { title: "Page not found" };

/** Any URL without a page, and any notFound() without a closer not-found screen. */
export default function NotFound() {
  return (
    <StatusPage
      code="404"
      title="This page isn’t here"
      actions={
        <>
          <ButtonLink href="/">Go to the home page</ButtonLink>
          <ButtonLink href="/app" variant="secondary">
            Open your workspaces
          </ButtonLink>
        </>
      }
    >
      <p>The link may be mistyped, or what it pointed to was moved, revoked or deleted.</p>
    </StatusPage>
  );
}
