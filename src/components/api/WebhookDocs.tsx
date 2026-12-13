import { Fragment } from "react";
import { Card } from "@/components/ui/Layout";
import { WEBHOOK_PAYLOAD_EXAMPLE, WEBHOOK_VERIFY_SNIPPET } from "@/lib/api/docs-examples";
import { DELIVERY_TIMEOUT_MS, RETRY_WINDOW_MS, retryDelayMs } from "@/lib/webhooks/backoff";
import { WEBHOOK_EVENTS, WEBHOOK_EVENT_DESCRIPTION } from "@/lib/webhooks/events";
import { DELIVERY_HEADER, EVENT_HEADER, SIGNATURE_HEADER, SIGNATURE_TOLERANCE_SECONDS } from "@/lib/webhooks/signing";
import { CodeBlock } from "./CodeBlock";
import s from "./api.module.css";

const firstRetryMinutes = retryDelayMs(1) / 60_000;
const longestGapHours = retryDelayMs(Number.MAX_SAFE_INTEGER) / 3_600_000;

/** How deliveries are sent, signed and retried, and how to verify them. Numbers come from the sender's own settings. */
export function WebhookDocs() {
  return (
    <Card title="Receiving events">
      <div className={s.docs}>
        <section aria-labelledby="hook-headers">
          <h3 id="hook-headers">What each delivery carries</h3>
          <dl className={s.facts}>
            <dt className={s.mono}>{SIGNATURE_HEADER}</dt>
            <dd>
              <span className={s.mono}>t=&lt;unix seconds&gt;,v1=&lt;signature&gt;</span>: a hex HMAC-SHA256 of{" "}
              <span className={s.mono}>{"`${t}.${rawBody}`"}</span>, keyed with the endpoint’s signing secret.
            </dd>
            <dt className={s.mono}>{EVENT_HEADER}</dt>
            <dd>The event name, the same as type in the body.</dd>
            <dt className={s.mono}>{DELIVERY_HEADER}</dt>
            <dd>Unique per delivery. Store it and ignore a delivery you’ve already handled.</dd>
            <dt>Body</dt>
            <dd>
              JSON with id, type, createdAt, livemode (false for the sandbox) and data. Application events carry the same
              application object as the API.
            </dd>
          </dl>
          <CodeBlock label="Example body" code={WEBHOOK_PAYLOAD_EXAMPLE} />
        </section>

        <section aria-labelledby="hook-rules">
          <h3 id="hook-rules">Delivery and retries</h3>
          <ul className={s.bullets}>
            <li>Only https URLs that resolve to public addresses. Redirects aren’t followed.</li>
            <li>Answer with any 2xx within {DELIVERY_TIMEOUT_MS / 1000} seconds. Do slow work after you’ve answered.</li>
            <li>
              Anything else, a timeout or a refused connection is retried with exponential backoff: {firstRetryMinutes},{" "}
              {firstRetryMinutes * 2}, {firstRetryMinutes * 4} minutes and so on, at most {longestGapHours} hours apart, for{" "}
              {RETRY_WINDOW_MS / 3_600_000} hours after the event.
            </li>
            <li>Retries mean an event can arrive more than once, and events can arrive out of order: use createdAt.</li>
          </ul>
        </section>

        <section aria-labelledby="hook-verify">
          <h3 id="hook-verify">Verify the signature</h3>
          <p>
            Check every delivery before you trust it. Use the raw body as received, compare in constant time, and refuse
            timestamps more than {SIGNATURE_TOLERANCE_SECONDS / 60} minutes old so a captured delivery can’t be replayed.
          </p>
          <CodeBlock label="Node.js verification" code={WEBHOOK_VERIFY_SNIPPET} />
        </section>

        <section aria-labelledby="hook-events">
          <h3 id="hook-events">Events</h3>
          <dl className={s.facts}>
            {WEBHOOK_EVENTS.map((event) => (
              <Fragment key={event}>
                <dt className={s.mono}>{event}</dt>
                <dd>{WEBHOOK_EVENT_DESCRIPTION[event]}</dd>
              </Fragment>
            ))}
          </dl>
        </section>
      </div>
    </Card>
  );
}
