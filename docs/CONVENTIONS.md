# Conventions

How code is written in this app. Read with `AGENTS.md` (Next.js 16 specifics) and
`docs/PLAN.md` (scope and order). The bar: code that holds up to review. Clear names,
correct types, no `any`, no silent catches, no dead code, no TODOs, no debug logs, no mocks.

## Pages (Next.js 16, Cache Components on)

- A page is a thin, synchronous default export typed with the global helpers
  (`PageProps<"/w/[slug]/raise">`, `LayoutProps<...>`). It renders an async content
  component inside `<Suspense fallback={<PageSkeleton />}>`. Reading `params`,
  `searchParams`, cookies or the database outside a Suspense boundary is a build error.
- The content component calls `requireWorkspace(slug)` (or `requireUser(next)`) from
  `@/lib/session`. Never read the session any other way.
- Run `pnpm next typegen` after adding routes so `PageProps` knows them.

## Mutations

- Server actions live in an `actions.ts` (`"use server"`) beside the page that uses them.
- Each action: `const ctx = await authorizeWorkspace(slug, { feature: "raise_crm" })`
  (role defaults to member; pass `role: "owner"` where needed), validate input with Zod,
  scope every query by `ctx.workspace.id`, record significant changes with `recordAudit`,
  call `refresh()` from `next/cache`, and return an `ActionResult` built with `ok`, `fail`,
  `zodFieldErrors` and `toActionError` from `@/lib/action-result`. Wrap the body in
  try/catch and return `toActionError(error)`; it passes user-safe messages through and
  logs the rest.
- Client forms call actions inside `startTransition` from `onSubmit` (not `<form action>`),
  so a validation error never wipes what the person typed. Show `fieldErrors` inline and
  the general `error` in an `<Alert tone="error">`.

## Data

- `getDb()` from `@/db`; Drizzle's select/insert/update builders; `sql` only where the
  builders can't express it. Use a transaction when several writes must land together.
- The schema in `src/db/schema` is shared and changes go through one person: generate a
  migration with `pnpm db:generate --name <change>` and apply it with `pnpm db:migrate`.
- Money is `numeric` in major units (`amount()`), read as numbers. Dates that are
  calendar days are `date` strings (`YYYY-MM-DD`); moments are `timestamptz`.
- Config comes from `env` in `@/lib/env`, never `process.env`.

## Paid features

- Check access with `canView(ctx.access, feature)` and `canUse(...)` from
  `@/lib/entitlements`. When a feature is locked, render `<SoftWall>` with a preview built
  from the workspace's own data (never an empty page). In read-only mode render
  `<ReadOnlyBanner>` and disable every control that changes data.

## Files, jobs, email, audit

- Uploads: a server action calls `beginUpload` (returns a presigned PUT URL), the browser
  PUTs the file, then another action calls `finishUpload`. Members open files through
  `/api/files/[id]` (audited). Public viewers get their own audited route.
- Background work: `enqueueJob(type, payload, { runAt, dedupeKey })`. Each domain exports
  its handlers as `export const <domain>JobHandlers: JobRegistry` from
  `src/lib/<domain>/jobs.ts`; they are wired into `src/lib/jobs/registry.ts` centrally.
- Email: enqueue `email.send` with `{ to, subject, text }` rather than sending inline.
- Audit: views, downloads, exports, stage changes, sharing, billing changes, AI actions.

## UI

- Use the kit in `src/components/ui` (Button, ButtonLink, fields, PageHeader, Card, Kpis,
  Pill, Stack, EmptyState, Alert, Skeleton, PageSkeleton, Dialog, SoftWall). Feature
  styles go in a CSS module in the feature's component folder, using the tokens in
  `globals.css`. No inline styles except computed widths and heights.
- Every list has loading, empty (with a next action) and error states. Real `<button>` and
  `<a>`; visible focus; 40px minimum targets; labels on every field; keyboard alternative
  for drag and drop; works at 375px; respects reduced motion; light and dark themes.
- Copy: sentence case, plain words, active voice, specific ("Add investors", not "Submit").
- Numbers, money and dates through `@/lib/format` (`money`, `date`, `percent`, ...), with
  the `.num` class for tabular figures.

## Tests

- Pure logic (scoring, metrics, validation, state machines) lives in modules without
  `server-only` so Vitest can test it: `src/**/*.test.ts`. Run `pnpm test`.
- Before handing off: `pnpm typecheck`, `pnpm lint`, `pnpm test` clean for your files.
