import { Kpis, Pill, Stack } from "@/components/ui/Layout";
import { apiExamples } from "@/lib/api/docs-examples";
import { API_REQUESTS_PER_MINUTE } from "@/lib/api/rate-window";
import { integer } from "@/lib/format";
import { WEBHOOK_EVENTS } from "@/lib/webhooks/events";
import { CodeBlock } from "./CodeBlock";
import s from "./api.module.css";

/** Soft-wall preview: what the API would give this workspace, from its own numbers. */
export function ApiPreview({ workspaceName, applications, baseUrl }: { workspaceName: string; applications: number; baseUrl: string }) {
  const first = apiExamples(baseUrl)[0];
  return (
    <Stack>
      <Kpis
        items={[
          { label: `Applications in ${workspaceName} the API can read`, value: integer(applications) },
          { label: "Webhook events", value: integer(WEBHOOK_EVENTS.length) },
          { label: "Requests a minute per key", value: integer(API_REQUESTS_PER_MINUTE) },
        ]}
      />
      {first ? <CodeBlock label={first.title} code={first.code} /> : null}
      <div className={s.rowTitle}>
        {WEBHOOK_EVENTS.map((event) => (
          <Pill key={event}>{event}</Pill>
        ))}
      </div>
    </Stack>
  );
}
