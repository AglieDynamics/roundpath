import { env } from "@/lib/env";
import { EMBED_MAX_HEIGHT, EMBED_MIN_HEIGHT, HEIGHT_MESSAGE } from "@/lib/intake/form-embed";
import { findPublicForm } from "@/lib/intake/forms";

/**
 * /embed/{slug}.js: the one-line embed for Investor Fund pitch forms. The script inserts an
 * iframe of /apply/{slug}?embed=1 right after its own <script> tag and sizes it to the form's
 * height, which the form reports with postMessage. Height messages are accepted only from the
 * RoundPath origin and from that iframe. Forms that can't be embedded get a bare 404.
 */

const INITIAL_HEIGHT = 900;

function embedScript(input: { origin: string; src: string; title: string }): string {
  const json = (value: string | number) => JSON.stringify(value);
  return `(function () {
  var script = document.currentScript;
  if (!script) return;
  var origin = ${json(input.origin)};
  var frame = document.createElement("iframe");
  frame.src = ${json(input.src)};
  frame.title = ${json(input.title)};
  frame.loading = "lazy";
  frame.style.width = "100%";
  frame.style.border = "0";
  frame.style.display = "block";
  frame.style.height = ${json(`${INITIAL_HEIGHT}px`)};
  var parent = script.parentNode && script.parentNode !== document.head ? script.parentNode : document.body;
  parent.insertBefore(frame, script.parentNode === parent ? script.nextSibling : null);
  window.addEventListener("message", function (event) {
    if (event.origin !== origin || event.source !== frame.contentWindow) return;
    var data = event.data;
    if (!data || data.type !== ${json(HEIGHT_MESSAGE)}) return;
    var height = Number(data.height);
    if (!isFinite(height)) return;
    frame.style.height = Math.min(${EMBED_MAX_HEIGHT}, Math.max(${EMBED_MIN_HEIGHT}, Math.ceil(height))) + "px";
  });
})();
`;
}

const notFound = () =>
  new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

export async function GET(_request: Request, { params }: RouteContext<"/embed/[script]">) {
  const { script } = await params;
  const slug = /^(.+)\.js$/.exec(script)?.[1];
  if (!slug) return notFound();
  const form = await findPublicForm(slug);
  if (!form?.embedAllowed) return notFound();

  const origin = new URL(env.APP_URL).origin;
  const src = new URL(`/apply/${form.slug}?embed=1`, origin).toString();
  return new Response(embedScript({ origin, src, title: `Apply to ${form.investorName}` }), {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
