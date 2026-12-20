import { Card } from "@/components/ui/Layout";
import { NOTES_EXCERPT_MAX } from "@/lib/integrations/hubspot/payloads";
import s from "./hubspot.module.css";

function Mark({ sent }: { sent: boolean }) {
  return (
    <span className={sent ? s.mark : `${s.mark} ${s.markOff}`} aria-hidden="true">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        {sent ? <path d="M5 12.5 10 17 19 7" /> : <path d="M6 6l12 12M18 6 6 18" />}
      </svg>
    </span>
  );
}

/** What the sync sends to HubSpot and what it never sends, in plain words. */
export function SyncScope() {
  return (
    <Card title="What goes to HubSpot">
      <ul className={s.scope}>
        <li>
          <Mark sent />
          <span>
            <b>Deals</b>: company name, round size and currency, stage, close date (from the due date), the next step and up to{" "}
            {NOTES_EXCERPT_MAX} characters of notes. Updated each time a deal is added, edited or moved.
          </span>
        </li>
        <li>
          <Mark sent />
          <span>
            <b>Companies</b>: matched to a HubSpot company with the same web domain, or created. RoundPath doesn’t edit companies
            afterwards.
          </span>
        </li>
        <li>
          <Mark sent />
          <span>
            <b>Founders</b>: for deals from your pitch form, the founder’s name and email as a contact, linked to the deal and company.
          </span>
        </li>
        <li>
          <Mark sent={false} />
          <span>
            <b>Never sent</b>: decks, scorecards, IC memos, diligence checklists and documents.
          </span>
        </li>
        <li>
          <Mark sent={false} />
          <span>
            <b>One way only</b>: changes made in HubSpot don’t come back to RoundPath, empty fields in RoundPath don’t clear HubSpot
            values, and a deal you delete in RoundPath stays in HubSpot.
          </span>
        </li>
      </ul>
    </Card>
  );
}
