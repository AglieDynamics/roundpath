import { ProviderIcon } from "@/components/auth/ProviderIcon";
import { ButtonLink } from "@/components/ui/Button";
import { Pill, type Tone } from "@/components/ui/Layout";
import { Alert, EmptyState } from "@/components/ui/States";
import { date, dateTime, integer } from "@/lib/format";
import type { MailboxSummary } from "@/lib/integrations/mail/connections";
import { MAILBOX_LABEL, type MailProvider } from "@/lib/integrations/mail/providers";
import { ConnectMailboxButton } from "./ConnectMailboxButton";
import { MailboxActions } from "./MailboxActions";
import s from "./mail.module.css";

function mailboxState(mailbox: MailboxSummary): { label: string; tone: Tone } {
  if (mailbox.status === "needs_reconnect") return { label: "Reconnect needed", tone: "danger" };
  if (mailbox.status === "disconnected") return { label: "Disconnected", tone: "neutral" };
  if (mailbox.lastError) return { label: "Retrying", tone: "warn" };
  if (!mailbox.lastSyncedAt) return { label: "First sync running", tone: "accent" };
  return { label: "Syncing", tone: "ok" };
}

/** The person's connected mailbox: status, last sync, last error and what they can do. */
function ConnectedMailbox({ slug, mailbox, canConnect }: { slug: string; mailbox: MailboxSummary; canConnect: boolean }) {
  const state = mailboxState(mailbox);
  const name = MAILBOX_LABEL[mailbox.provider];
  const broken = mailbox.status !== "active";
  return (
    <article className={s.mailbox} aria-labelledby="mailbox-name">
      <div className={s.identity}>
        <span className={s.mark}>
          <ProviderIcon provider={mailbox.provider} size={22} />
        </span>
        <div className={s.who}>
          <b id="mailbox-name">{name}</b>
          <span className={s.address}>
            {mailbox.label ? `${mailbox.label} · ` : null}
            {mailbox.address}
          </span>
        </div>
        <Pill tone={state.tone}>{state.label}</Pill>
      </div>

      {mailbox.lastError ? (
        <Alert tone={broken ? "error" : "warn"} title={broken ? "Syncing has stopped" : "The last sync didn’t finish"}>
          {mailbox.lastError}
        </Alert>
      ) : null}

      <dl className={s.facts}>
        <div>
          <dt>Last sync</dt>
          <dd className="num">{mailbox.lastSyncedAt ? dateTime(mailbox.lastSyncedAt) : "Not finished yet"}</dd>
        </div>
        <div>
          <dt>Connected</dt>
          <dd className="num">{date(mailbox.connectedAt)}</dd>
        </div>
      </dl>

      <div className={s.actions}>
        {broken ? (
          <ConnectMailboxButton slug={slug} provider={mailbox.provider} label={`Reconnect ${name}`} disabled={!canConnect} />
        ) : null}
        <MailboxActions slug={slug} provider={mailbox.provider} canRescan={canConnect && !broken} />
      </div>
    </article>
  );
}

/**
 * The mailbox section of Settings, Connections: the connected mailbox, or the choice of
 * providers configured on this server, or a note when none is.
 */
export function MailboxPanel({
  slug,
  mailbox,
  providers,
  canConnect,
  investorEmails,
}: {
  slug: string;
  mailbox: MailboxSummary | null;
  providers: readonly MailProvider[];
  /** Member access and a plan that allows changes. */
  canConnect: boolean;
  /** Investors on the board with a contact email. */
  investorEmails: number;
}) {
  return (
    <section className={s.section} aria-labelledby="mailbox-title">
      <div className={s.sectionHead}>
        <h2 id="mailbox-title">Your mailbox</h2>
        <p>
          {investorEmails === 0
            ? "No investor on your raise board has an email address yet. Add one on an investor’s page; emails with them are then logged on their card."
            : `${integer(investorEmails)} ${investorEmails === 1 ? "investor" : "investors"} on your raise board ${investorEmails === 1 ? "has" : "have"} an email address. Emails with them are logged on their cards.`}
        </p>
      </div>
      {mailbox ? (
        <ConnectedMailbox slug={slug} mailbox={mailbox} canConnect={canConnect} />
      ) : providers.length === 0 ? (
        <EmptyState
          title="Mailbox sync isn’t available yet"
          actions={
            <ButtonLink href={`/w/${slug}/raise`} variant="secondary">
              Open your raise board
            </ButtonLink>
          }
        >
          Connecting Gmail or Outlook hasn’t been set up on this RoundPath server. Until it is, log emails on each
          investor’s page.
        </EmptyState>
      ) : (
        <EmptyState
          title="No mailbox connected"
          actions={
            <div className={s.choices}>
              {providers.map((provider, i) => (
                <ConnectMailboxButton
                  key={provider}
                  slug={slug}
                  provider={provider}
                  variant={i === 0 ? "primary" : "secondary"}
                  disabled={!canConnect}
                />
              ))}
            </div>
          }
        >
          Connect the mailbox you write to investors from. You can connect one per workspace and disconnect it any time.
        </EmptyState>
      )}
    </section>
  );
}

/** What sync reads and keeps, in plain words. */
export function MailboxPrivacy() {
  return (
    <section className={s.section} aria-labelledby="reads-title">
      <div className={s.sectionHead}>
        <h2 id="reads-title">What RoundPath reads</h2>
      </div>
      <ul className={s.reads}>
        <li>The sender, recipients, subject and date of each email. Never the message itself or its attachments.</li>
        <li>Only emails with an investor on your raise board are logged, as an entry on their card. Everything else is skipped and not stored.</li>
        <li>The first sync looks back 90 days. After that, RoundPath checks for new mail regularly.</li>
        <li>Your mailbox is yours: other members see the logged entries, never your inbox.</li>
        <li>Disconnecting deletes RoundPath’s access straight away. Entries already logged stay on the cards.</li>
      </ul>
    </section>
  );
}
