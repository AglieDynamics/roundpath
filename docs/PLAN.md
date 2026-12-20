# RoundPath web app: build plan and status

Source of truth for scope: the RoundPath paid services product specification (10 Dec 2026),
kept outside this repo. The earlier claude.ai artifact site is the reference for the MVP
screens (Directory, Match, Shortlist, Evaluate, Matching Engine, About) and the brand.

Decision (10 Dec 2026): rebuild as a real web app rather than extend the artifact, so outside
founders, investors and LPs can use it, and Stripe, the REST API and webhooks are real.

## Stack

- Next.js 16.5 App Router, TypeScript strict, `cacheComponents` on (see AGENTS.md: read
  `node_modules/next/dist/docs` before writing code). Pages that read the session or the
  database render their content inside `<Suspense>` with a skeleton fallback.
  Mutations are server actions that call `refresh()`.
- Postgres + Drizzle ORM (`src/db`). Local: Homebrew Postgres, database `roundpath`.
  Production: Neon, EU region.
- Better Auth (email + password, email verification, two-factor TOTP; Google and
  Microsoft sign-in once configured).
- S3-compatible storage. Local: SeaweedFS in docker-compose (MinIO images are no longer
  published). Production: AWS S3 eu-central-1 or Cloudflare R2 (EU). Uploads go browser to
  storage with presigned PUT; downloads are logged, then redirected to a short-lived URL.
- Email over SMTP. Local: Mailpit (inbox http://localhost:8025).
- Stripe Checkout, Customer Portal, Stripe Tax, webhooks. Trials (14 days, no card) run in-app.
- Claude API (`@anthropic-ai/sdk`, model `claude-opus-5-5`). Deck scoring is two calls:
  1) PDF documents (and Excel/Word as custom-content documents) with `citations` on, to
     extract a claims register cited by page, sheet and row, or paragraph;
  2) structured output scoring the eight dimensions against those claim ids.
  (Citations and structured outputs cannot be combined in one request.) Decks over 32 MB
  go through the Files API.
- Jobs: `jobs` table, run by `after()` on enqueue and by `/api/cron/jobs`, called every 5
  minutes by a GitHub Actions workflow (or every minute by Vercel Pro cron).
- Plain CSS with the brand tokens documented in `brand.md`.

## Done

- Next.js scaffold in `web/`, dependencies installed.
- Full database schema for every domain in the spec (`src/db/schema/*`), migration
  `0000_init` generated and applied locally (68 tables).
- 18,554 investors loaded from `data/investors.json` (`pnpm db:seed:investors`). The file is
  git-ignored because this repo is public; copy it into `data/` to seed a database.
- `docker-compose.yml` (SeaweedFS storage + Mailpit), bucket created (`pnpm dev:storage`).
- `.env.example`; `.env.local` with generated dev secrets (git-ignored).
- Libraries: `lib/env.ts` (per-variable lazy validation), `lib/crypto.ts` (tokens, SHA-256,
  HMAC, scrypt link passwords, AES-256-GCM), `lib/format.ts` (money, dates, percent, multiple),
  `lib/taxonomy.ts` (stages, sectors, pipeline columns, review gates), `lib/plans.ts`
  (plan catalogue), `lib/email.ts` (SMTP).
- Public landing page (`src/app/page.tsx`, `src/components/landing/`) with a working
  early-access form (`access_requests` table, notification email), deployed on Vercel.

## Phase 1 (built on feat/phase-1, not yet merged to main)

Sign-in with email confirmation, password reset and authenticator two-factor (backup
codes too); founder and investor workspaces with roles; plans, 14-day trials, 90-day
read-only after a downgrade and soft walls; direct-to-storage uploads; a Postgres job
queue with daily crons; Match, Directory and Shortlist; the Raise board, investor page,
outreach, tasks, round dashboard and CSV/PDF exports; versioned decks, tracked links with
a page-timing viewer and submissions with 14-day reminders; Stripe billing (off until
keys are set), members and invites, account security. Reviewed for security; DB-backed
auth rate limits and security headers added.

## Phase 2 and 3 (built on feat/phase-1, not yet merged to main)

- Evaluate: the engine ported from the earlier site, the two-step Claude pipeline (claims
  register with page citations, then structured scoring against claim ids), Snapshot and
  Pro orders for founders with the monthly Pro allowance, memo PDF, public /evaluate page.
- Portfolio: home, deal pipeline, deal page with signed diligence and IC memo (PDF/Word),
  Sourcing (founder listings ranked by investor thesis, weekly digest).
- Holdings: vehicles, positions and mark history, SAFE/note conversion, founder update
  links, KPIs and runway alerts, fund metrics with drill-down.
- Data room: folders, verified-email access per investor (6-digit code), per-file view
  log, watermark with the viewer's email, one-click revoke; access shown on the investor page.
- Pitch intake: hosted form `/apply/[slug]` and the `/embed/{slug}.js` script (Investor
  Fund; only `/apply/{slug}?embed=1` may be framed), validation (DNS, email domain,
  duplicates, thesis), fit score plus an Evaluate Pro scorecard per deck, triage in
  Portfolio → Applications with the scorecard on each application.
- Public API v1: keys with read/write scope and live/test (sandbox) modes, 600/min rate
  limit, OpenAPI 3.1 at `/api/v1/openapi.json`, developer docs in settings. Signed
  webhooks for applications, deal stage changes, marks and founder updates, retried for
  24 hours.
- Premium evaluations, founder side: card payment through Stripe Checkout, delivery
  promise with a clock that pauses on reviewer questions, gate timeline by role, answers
  with files, withdrawal and late-delivery refunds, one free re-review, signed reports,
  shared `/r` links with view logs and a `/verify` page (SHA-256 of the signed report).
- Premium review console at `/review` for RoundPath's roster (`pnpm review:add` for the
  first lead): queue by promise with SLA colours, six gates with checklists, evidence,
  overrides and send-backs, questions to the founder, release, blind quality sampling,
  SLA emails to leads. Shared rules in `src/lib/review/rules.ts`.
- LP side (Investor Fund): LPs and commitments, capital calls and distributions per LP,
  capital accounts, quarterly letters and capital account statements (templates, frozen
  archive, PDF, send log), LP portal by invite, co-invest offers with soft commitments.

## Integrations, inbound reviews and launch readiness (built on feat/phase-1)

- Inbound: founders receive their AI scorecard when the investor's form promised it at the
  time they applied (one link per application, which the investor can turn off);
  investors buy a human Premium review of an application at the per-stage Premium price;
  pitch forms show the investor's logo.
- Google and Microsoft sign-in (provider-verified emails only; people with two-factor use
  email sign-in), Gmail and Outlook outreach sync from message headers only, limited to
  investor contacts the mailbox owner confirmed, and a one-way HubSpot deal sync for
  Investor Fund workspaces. Each appears once its keys are set.
- Evaluate reads Excel and Word files, cited by sheet and row or paragraph, behind a strict
  zip check and in an isolated worker with heap limits and a hard timeout.
- Match learns from outcomes (Matching Engine layers 4 and 5): replies, meetings, passes and
  investments, published once a day as bands, and only for investors with 5 outcomes from
  3 independent paying parties; hashes are keyed from APP_ENCRYPTION_KEY.
- Launch: privacy, terms and imprint pages; account and workspace deletion (password or a
  recent sign-in, durable storage cleanup); docs/DEPLOY.md; a GitHub Actions job runner
  every 5 minutes; /api/health, robots.txt, the sitemap and branded error pages.
- Reviewed for security and correctness and checked in the browser at 1440 and 375 px;
  the findings are fixed.

## Next

1. The owner's setup in docs/DEPLOY.md, then merge feat/phase-1 to main.
2. Decisions waiting on the owner:
   - the legal entity's details in src/lib/legal.ts and a lawyer's review of the
     privacy policy, terms and imprint;
   - whether evaluation orders (and their files) are kept 7 years after a workspace is
     deleted, as the spec's review evidence rule suggests (today deletion removes them, and
     the privacy policy says so).
3. Later: a deal stage history table (outcomes record a deal's current stage only), an
   explicit 7-year purge job, proxying directory logos instead of loading them from each
   investor's site, and a Zapier app (webhooks and the API cover Zapier until then).

## Known gaps

- Nothing has run against live Stripe, Claude, Google, Microsoft or HubSpot yet: each is
  built against its documented API and unit-tested, and checked locally through the same
  code paths their webhooks and callbacks use. Test each with its test keys (DEPLOY.md).
- Gmail sync needs Google's verification of the restricted gmail.metadata scope (with a
  yearly security assessment); until then only listed test users can connect Gmail.
- Match learning stays inactive until at least 3 paying parties have recorded outcomes
  for an investor.
- On Vercel Hobby the job runner is the GitHub Actions workflow (every 5 minutes); Vercel
  Pro can run it every minute instead (DEPLOY.md).
- The worker's heap limit is overridden by a process-wide `--max-old-space-size`; the
  per-part caps are the main defence. Check the worker chunk in the first Vercel build.
- The data room watermark deters casual sharing; a determined viewer can still capture the screen.
- The second partner's blind read hides the released grade on the quality page only; the
  order page still shows it.
- `/verify/{id}` still shows signers and dates after the founder turns a link off (by
  design; it shows no report content).
- Unknown share links (`/r`, `/verify`, `/c`, `/room`) render a not-found page with HTTP
  200, a limit of streaming with Cache Components; they're marked noindex.

## Plan catalogue (placeholder prices from the spec)

| Plan | Price | Notes |
|---|---|---|
| Free | €0 | Directory, Match top 30, Shortlist 25, Evaluate Snapshot, Sourcing top 3 |
| Founder Pro | €49/mo, €490/yr | Raise CRM, tracked links, outreach, reminders, data room 2 GB, Evaluate Pro monthly |
| Premium review | €1,500 / €2,500 / €3,500 | Per order: pre-seed / seed / Series A and later |
| Investor Pro | €79/mo, €790/yr | Portfolio, up to 50 positions, founder updates, KPIs, Evaluate Pro on inbound, hosted form |
| Investor Fund | €390/mo, €3,900/yr | + €59 per extra seat; unlimited positions, vehicles, LP reporting, roles, audit, API, embed |

## Needed from the owner

Everything is in docs/DEPLOY.md: legal details, Vercel (Pro for commercial use), Neon
migrations and the investor directory, an EU storage bucket, an email provider with the
domain verified, Stripe, a Claude API key, the first reviewer lead, the job runner, and the
optional Google, Microsoft and HubSpot apps.

## Not buildable as software (spec items handled outside the app)

SOC 2, legal opinions per market, the partner administrator for SPVs, KYC and money
movement, publishing a Zapier app (needs a Zapier developer account).

## Local development

    docker compose up -d        # storage + mail
    pnpm db:migrate
    pnpm db:seed:investors
    pnpm dev:storage            # once, creates the bucket
    pnpm dev
