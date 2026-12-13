import { Card } from "@/components/ui/Layout";
import { ERROR_ENVELOPE_EXAMPLE, KEY_VARIABLE, LIST_RESPONSE_EXAMPLE, apiExamples } from "@/lib/api/docs-examples";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/api/pagination";
import { API_REQUESTS_PER_MINUTE } from "@/lib/api/rate-window";
import { CodeBlock } from "./CodeBlock";
import s from "./api.module.css";

/** Developer docs for the REST API, with curl examples against this app's base URL. */
export function ApiDocs({ baseUrl, openApiUrl, webhooksHref }: { baseUrl: string; openApiUrl: string; webhooksHref: string }) {
  const examples = apiExamples(baseUrl);
  return (
    <Card title="Developer docs">
      <div className={s.docs}>
        <section aria-labelledby="docs-basics">
          <h3 id="docs-basics">Basics</h3>
          <dl className={s.facts}>
            <dt>Base URL</dt>
            <dd className={s.mono}>{baseUrl}</dd>
            <dt>Format</dt>
            <dd>JSON over HTTPS. Times are ISO 8601 in UTC; calendar days are YYYY-MM-DD; money is in major units with its currency.</dd>
            <dt>Authentication</dt>
            <dd>
              <span className={s.mono}>Authorization: Bearer rp_live_…</span>. Keep keys on your server; never put one in a
              browser or an app.
            </dd>
            <dt>Scopes</dt>
            <dd>Read keys can make GET requests. Write keys can call every endpoint.</dd>
            <dt>Live and test</dt>
            <dd>Live keys act on this workspace. Test keys act only on its sandbox, so you can build before going live.</dd>
            <dt>Reference</dt>
            <dd>
              <a href={openApiUrl}>OpenAPI 3.1 document</a> for code generators and API clients.
            </dd>
          </dl>
        </section>

        <section aria-labelledby="docs-limits">
          <h3 id="docs-limits">Rate limits</h3>
          <p>
            Each key can make {API_REQUESTS_PER_MINUTE} requests a minute. Every response carries{" "}
            <span className={s.mono}>X-RateLimit-Limit</span>, <span className={s.mono}>X-RateLimit-Remaining</span> and{" "}
            <span className={s.mono}>X-RateLimit-Reset</span> (Unix seconds). Past the limit you get a 429 with{" "}
            <span className={s.mono}>Retry-After</span> in seconds.
          </p>
        </section>

        <section aria-labelledby="docs-errors">
          <h3 id="docs-errors">Errors</h3>
          <p>
            Every error has the same shape. <span className={s.mono}>code</span> is stable for your program;{" "}
            <span className={s.mono}>message</span> is plain words you can show; <span className={s.mono}>details</span>{" "}
            names each field to fix.
          </p>
          <CodeBlock label="Error response" code={ERROR_ENVELOPE_EXAMPLE} />
        </section>

        <section aria-labelledby="docs-pages">
          <h3 id="docs-pages">Pagination</h3>
          <p>
            Lists return <span className={s.mono}>data</span> and <span className={s.mono}>nextCursor</span>. Ask for up to{" "}
            {MAX_PAGE_SIZE} rows with <span className={s.mono}>?limit=</span> ({DEFAULT_PAGE_SIZE} by default), then pass{" "}
            <span className={s.mono}>?cursor=</span> with the last <span className={s.mono}>nextCursor</span> until it is null.
          </p>
          <CodeBlock label="List response" code={LIST_RESPONSE_EXAMPLE} />
        </section>

        <section aria-labelledby="docs-examples">
          <h3 id="docs-examples">Examples</h3>
          <p>
            Set your key once with <span className={s.mono}>export {KEY_VARIABLE}=rp_test_…</span>, then copy any request.
            Submitted applications are checked, scored and announced to your <a href={webhooksHref}>webhooks</a>.
          </p>
          <div className={s.examples}>
            {examples.map((example, i) => (
              <details key={example.id} className={s.example} open={i === 0}>
                <summary>
                  <span className={s.method}>{example.request}</span>
                  {example.title}
                </summary>
                <div className={s.exampleBody}>
                  <p>{example.description}</p>
                  <CodeBlock label={example.title} code={example.code} />
                </div>
              </details>
            ))}
          </div>
        </section>
      </div>
    </Card>
  );
}
