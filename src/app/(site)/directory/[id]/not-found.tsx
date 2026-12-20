import { PageBand } from "@/components/site/PageBand";
import site from "@/components/site/site.module.css";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/States";

export default function InvestorNotFound() {
  return (
    <>
      <PageBand kicker="Directory" title="Investor not found" />
      <div className={`wrap ${site.main}`}>
        <EmptyState
          title="This investor isn’t in the directory"
          actions={
            <>
              <ButtonLink href="/directory">Search the directory</ButtonLink>
              <ButtonLink href="/match" variant="secondary">
                Run Match
              </ButtonLink>
            </>
          }
        >
          The link may be mistyped, or the firm asked to be removed.
        </EmptyState>
      </div>
    </>
  );
}
