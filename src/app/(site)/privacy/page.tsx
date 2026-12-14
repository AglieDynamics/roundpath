import type { Metadata } from "next";
import Link from "next/link";
import { Basis, Entries, LegalDocument, Summary, type LegalSection } from "@/components/site/LegalDocument";
import { BACKUP_RETENTION_DAYS, LEGAL_ENTITY, PROCESSORS } from "@/lib/legal";
import { READ_ONLY_DAYS_AFTER_DOWNGRADE } from "@/lib/plans";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "What personal data RoundPath collects, why, who processes it, how long it is kept and how to export or delete it.",
};

const entity = LEGAL_ENTITY;
const privacyMail = <a href={`mailto:${entity.privacyEmail}`}>{entity.privacyEmail}</a>;

const SECTIONS: readonly LegalSection[] = [
  {
    id: "summary",
    title: "In short",
    body: (
      <Summary>
        <p>We collect what you give us to run your workspace, and the logs needed to keep it secure.</p>
        <p>
          Your data is yours. We never sell it, never use your uploads to train AI models, and never show your deck, data
          or evaluation to anyone you didn’t choose.
        </p>
        <p>Your data is stored in the EU. We only use cookies the service needs, so there is no cookie banner.</p>
        <p>
          You can export and delete your data yourself, from your workspace settings and your account page, or ask us at{" "}
          {privacyMail}.
        </p>
      </Summary>
    ),
  },
  {
    id: "controller",
    title: "Who is responsible",
    body: (
      <>
        <p>
          {entity.name}, {entity.address.join(", ")}, is responsible for the personal data described here (the controller).
          Write to {privacyMail} with any question about your data.
          {entity.dataProtectionOfficer ? ` Our data protection officer is ${entity.dataProtectionOfficer}.` : null}
        </p>
        <p>
          Workspaces often hold data about other people: investors on a founder’s board, viewers of a tracked link, a
          fund’s LPs, founders who apply through a pitch form. For that data, the workspace’s organisation is the
          controller and decides what happens to it. We process it on their behalf, under the data processing terms in{" "}
          <Link href="/terms#data-processing">our terms</Link>. If a workspace holds data about you, ask that organisation
          first; we pass on requests that reach us.
        </p>
      </>
    ),
  },
  {
    id: "data",
    title: "What we collect and why",
    body: (
      <>
        <h3>Your account</h3>
        <p>
          Your name, email address and password (stored only as a hash we can’t read back), your two-factor settings, and
          your sign-in sessions with their IP address and browser. If you sign in with Google or Microsoft, we receive your
          name, email address and whether the provider has verified it, nothing more. We use all this to sign you in and
          keep your account safe.
        </p>
        <Basis>performing our contract with you (Art. 6(1)(b) GDPR); security of the service (Art. 6(1)(f)).</Basis>

        <h3>Workspaces, members and billing</h3>
        <p>
          The workspace name, its members and their roles, invites (the invited email address), the plan, trial and seat
          count. Stripe collects card details; we never see or store them. We keep the Stripe customer and subscription
          ids and the amounts of Premium orders.
        </p>
        <Basis>contract (Art. 6(1)(b)); tax and bookkeeping duties for payment records (Art. 6(1)(c)).</Basis>

        <h3>Files and records in your workspace</h3>
        <p>
          Decks, financial models, data room and deal documents, evaluation material, and the records you keep: investors
          on your raise board, outreach, tasks, submissions, deals, diligence, positions and marks, founder updates, LPs,
          commitments, capital calls, distributions and LP reports. Files are stored encrypted in an EU bucket and opened
          only by people with access to the workspace or a link you made, and, for a Premium review, by the named
          reviewers on that order.
        </p>
        <Basis>contract (Art. 6(1)(b)). For data about other people, the workspace’s organisation sets the basis (section 2).</Basis>

        <h3>Tracked deck links, shared reports and data rooms</h3>
        <p>
          When someone opens a link a workspace sent, we record when, which pages and for how long, downloads, the IP
          address, the browser, a random visitor id, and the email address the viewer confirmed if the link asks for one.
          Data rooms log every file view and download with the verified email. The sender sees these logs in their
          workspace. Links that ask for an email say so before anything is shown.
        </p>
        <Basis>the sender’s legitimate interest in knowing who read what they shared (Art. 6(1)(f)); we process this for the sender.</Basis>

        <h3>Pitch applications and LP portals</h3>
        <p>
          A founder who applies through an investor’s pitch form sends their name, email, company details, deck and
          answers, and we record which fields they agreed to share and when. An investor who invites you to their LP portal
          stores what they entered about you (name, email, commitment, capital account); when you accept, it is linked to
          your account. Both belong to the investor’s workspace.
        </p>
        <Basis>the founder’s consent for the shared fields (Art. 6(1)(a)); the investor’s contract with their LPs.</Basis>

        <h3>Connected accounts</h3>
        <p>
          Only if you connect them. With Gmail or Outlook, we read the metadata of emails with investors on your board
          (sender, recipients, date and subject) to log your outreach. With HubSpot, deals and companies sync between your
          workspace and your HubSpot portal. Access tokens are stored encrypted. You can disconnect at any time.
        </p>
        <Basis>contract, at your request (Art. 6(1)(b)).</Basis>

        <h3>The investor directory</h3>
        <p>
          The public directory describes investment firms, accelerators and angel networks: name, type, location, website,
          stage and sector focus and fund details, compiled from 15 public source lists. It shows firms, not contact emails
          or individual people. If an entry is about you, write to {privacyMail} to correct it or have it removed.
        </p>
        <Basis>our legitimate interest in helping founders find relevant investors (Art. 6(1)(f)).</Basis>

        <h3>Match, Shortlist and outcomes</h3>
        <p>
          Your saved investors and your last Match profile. Outcomes recorded in a workspace (a reply, a meeting, a pass)
          improve the Matching Engine as counts only, never with company names, decks or notes.
        </p>
        <Basis>contract (Art. 6(1)(b)); legitimate interest in better matching (Art. 6(1)(f)).</Basis>

        <h3>Early access and demo requests</h3>
        <p>Your name, email, company, what you want to use and your message, so we can reply.</p>
        <Basis>steps before a contract, at your request (Art. 6(1)(b)).</Basis>

        <h3>Emails we send</h3>
        <p>
          Account emails (confirming your address, password resets, invites) and the notifications and digests of the
          features you use. We don’t send marketing newsletters.
        </p>
        <Basis>contract (Art. 6(1)(b)).</Basis>

        <h3>Audit and security logs</h3>
        <p>
          Views, downloads, exports, edits, billing changes and AI actions, with the user id, IP address and browser. They
          show what happened in a workspace and help us stop abuse. API keys are stored only as a hash.
        </p>
        <Basis>legitimate interests in security and in proving what happened (Art. 6(1)(f)).</Basis>
      </>
    ),
  },
  {
    id: "ai",
    title: "Evaluations and AI",
    body: (
      <>
        <p>
          Evaluate sends the material of an order to Anthropic’s Claude API. Claude builds a register of claims with the
          file and page each comes from and drafts the scores; a fixed engine does every calculation. Anthropic does not
          train its models on this data, and neither do we: private uploads are never used to train any model.
        </p>
        <p>
          Premium evaluations are checked and signed by named RoundPath reviewers. Scores never reject a pitch application
          on their own; a person decides. An evaluation is an opinion on the material provided, not investment advice and
          not a valuation for accounting or tax.
        </p>
      </>
    ),
  },
  {
    id: "sharing",
    title: "Who we share data with",
    body: (
      <>
        <p>
          We don’t sell personal data. It goes to the people you choose (your workspace members, the recipients of your
          links, the investors you share a report with) and to these providers, who process it for us under data
          processing agreements:
        </p>
        <Entries
          items={PROCESSORS.map((p) => ({
            name: p.name,
            text: p.purpose,
            detail: p.onlyWhen ? `${p.location} ${p.onlyWhen}` : p.location,
          }))}
        />
        <p>We disclose data to authorities only when the law requires it.</p>
      </>
    ),
  },
  {
    id: "transfers",
    title: "Where your data is stored",
    body: (
      <p>
        The database and uploaded files are in the EU (Frankfurt), and the app runs in Frankfurt. Some providers are US
        companies or have staff outside the EU. Where data leaves the EU, it is covered by the EU-US Data Privacy Framework
        or the European Commission’s standard contractual clauses, as listed above.
      </p>
    ),
  },
  {
    id: "retention",
    title: "How long we keep it",
    body: (
      <Entries
        items={[
          { name: "Your account", text: "Until you delete it." },
          {
            name: "Workspace data and files",
            text: `Until the workspace is deleted. When a plan or trial ends, the workspace stays readable and exportable for ${READ_ONLY_DAYS_AFTER_DOWNGRADE} days; after that the paid features lock and the data stays until you delete it.`,
          },
          { name: "Link and data room logs", text: "As long as the link or data room exists in its workspace." },
          {
            name: "Evaluation orders and reports",
            text: "7 years from the order, so a report and the material it was based on can be checked later. Deleting the workspace deletes them sooner.",
          },
          { name: "Payment records", text: "As long as tax and bookkeeping law requires; Stripe keeps its own records." },
          {
            name: "Audit log",
            text: "7 years, also after an account or workspace is deleted. Entries name people by user id, and keep an email address where it was part of the action, such as an invite or a data room share.",
          },
          { name: "Early access and demo requests", text: "Until you ask us to delete them, or you delete your account." },
          { name: "Unfinished uploads", text: "Removed after one day." },
          { name: "Backups", text: `Deleted data can remain in database backups for up to ${BACKUP_RETENTION_DAYS} days.` },
        ]}
      />
    ),
  },
  {
    id: "cookies",
    title: "Cookies",
    body: (
      <>
        <p>
          RoundPath uses only the cookies the service needs. There are no analytics, advertising or third-party cookies,
          and nothing is kept in your browser’s local storage. Because every cookie is needed for something you asked
          for, the law doesn’t require consent, so there is no cookie banner.
        </p>
        <Entries
          items={[
            { name: "better-auth.*", text: "Keep you signed in, and carry the two-factor step.", detail: "Up to 7 days" },
            { name: "rp_deck_…", text: "Opens a tracked deck link after you entered its email or password.", detail: "30 days" },
            { name: "rp_room_code, rp_room_access", text: "Confirm your email for a data room.", detail: "10 minutes; 30 days" },
            { name: "rp_visitor", text: "A random id, so repeat views of a link or shared report count as one viewer.", detail: "1 year" },
            { name: "rp_update_…", text: "Lets a founder edit a monthly update they just sent.", detail: "30 days" },
          ]}
        />
        <p>
          The directory shows each investor’s logo from that investor’s own website, so your browser asks that site for the
          image and it sees your IP address.
        </p>
      </>
    ),
  },
  {
    id: "rights",
    title: "Your rights",
    body: (
      <>
        <p>
          You can ask for a copy of your data, have it corrected or deleted, limit how we use it, take it with you, and
          object to uses based on legitimate interests. Where you gave consent, you can withdraw it at any time.
        </p>
        <ul>
          <li>
            <b>Export it yourself.</b> Each workspace’s settings page has its exports, and the Shortlist downloads as CSV.
          </li>
          <li>
            <b>Delete it yourself.</b> Owners delete a workspace in its settings; you delete your account on your{" "}
            <Link href="/account">account page</Link>. Both take effect straight away.
          </li>
          <li>
            <b>Ask us.</b> Write to {privacyMail}. We answer within one month.
          </li>
        </ul>
        <p>
          You can also complain to a data protection authority, for example ours:{" "}
          <a href={entity.supervisoryAuthority.url}>{entity.supervisoryAuthority.name}</a>.
        </p>
      </>
    ),
  },
  {
    id: "security",
    title: "Security",
    body: (
      <p>
        Data is encrypted in transit (TLS 1.2 or later) and at rest. Passwords are hashed, and connected-account tokens and
        webhook secrets are encrypted with a key only the app holds. Two-factor sign-in, roles per workspace and the audit
        log limit and record access. If a breach puts your data at risk, we tell you and the authority as the law requires.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to this policy",
    body: (
      <p>
        When this policy changes, the date at the top changes too. We email workspace owners before a change that affects
        how their data is used.
      </p>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <LegalDocument
      title="Privacy policy"
      intro="What we collect, why, who processes it and how to export or delete it."
      current="/privacy"
      sections={SECTIONS}
    />
  );
}
