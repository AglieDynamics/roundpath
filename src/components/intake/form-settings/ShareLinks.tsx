import { CopyButton } from "@/components/account/CopyButton";
import { Pill } from "@/components/ui/Layout";
import s from "./form-settings.module.css";

/** Escapes a value for a double-quoted HTML attribute in a snippet people paste into their site. */
function attribute(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}

/** The hosted link and, on Investor Fund, the embed snippets for a saved pitch form. */
export function ShareLinks({
  appUrl,
  formSlug,
  investorName,
  active,
  embedAllowed,
}: {
  appUrl: string;
  formSlug: string;
  investorName: string;
  active: boolean;
  embedAllowed: boolean;
}) {
  const hosted = `${appUrl}/apply/${formSlug}`;
  const script = `<script src="${appUrl}/embed/${formSlug}.js" async></script>`;
  const iframe = `<iframe src="${hosted}?embed=1" title="Apply to ${attribute(investorName)}" width="100%" height="1200" style="border:0"></iframe>`;

  return (
    <div className={s.links}>
      <div className={s.linkRow}>
        <div className={s.linkHead}>
          Hosted form
          <Pill tone={active ? "ok" : "warn"}>{active ? "Taking applications" : "Turned off"}</Pill>
        </div>
        <p className={s.code}>{hosted}</p>
        <div className={s.linkActions}>
          <CopyButton text={hosted} label="Copy link" />
          <a href={hosted} target="_blank" rel="noopener noreferrer">
            Open the form
          </a>
        </div>
      </div>

      {embedAllowed ? (
        <div className={s.linkRow}>
          <div className={s.linkHead}>Embed on your site</div>
          <p className={s.muted}>Paste this where the form should appear. It sizes itself to the form.</p>
          <pre className={s.code}>
            <code>{script}</code>
          </pre>
          <CopyButton text={script} label="Copy embed code" />
          <p className={s.muted}>Or place the form in an iframe yourself:</p>
          <pre className={s.code}>
            <code>{iframe}</code>
          </pre>
          <CopyButton text={iframe} label="Copy iframe code" />
        </div>
      ) : (
        <p className={s.muted}>Embedding the form on your own site comes with Investor Fund.</p>
      )}
    </div>
  );
}
