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
- Better Auth (email + password, email verification, two-factor TOTP). Not yet wired.
- S3-compatible storage. Local: SeaweedFS in docker-compose (MinIO images are no longer
  published). Production: AWS S3 eu-central-1 or Cloudflare R2 (EU). Uploads go browser to
  storage with presigned PUT; downloads are logged, then redirected to a short-lived URL.
- Email over SMTP. Local: Mailpit (inbox http://localhost:8025).
- Stripe Checkout, Customer Portal, Stripe Tax, webhooks. Trials (14 days, no card) run in-app.
- Claude API (`@anthropic-ai/sdk`, model `claude-opus-5-5`). Deck scoring is two calls:
  1) PDF document with `citations` on, to extract a claims register with page numbers;
  2) structured output scoring the eight dimensions against those claim ids.
  (Citations and structured outputs cannot be combined in one request.) Decks over 32 MB
  go through the Files API.
- Jobs: `jobs` table, run by `after()` on enqueue and by Vercel Cron every minute.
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

## Next

1. Remaining product features:
   - Inbound founders see their scorecard when the investor allows it
     (`pitch_forms.share_scorecard_with_founder`), using shared reports.
   - Investors flag an application for human review: the Premium gates on an inbound
     scorecard (needs a price and payment decision).
   - Outreach sync from Gmail and Outlook (the landing page promises it; only manual
     logging exists). Needs Google and Microsoft OAuth app review.
   - Sign in with Google and Microsoft (SSO in the spec); two-factor is done.
   - Outcomes feeding the Matching Engine's response and intent layers (4 and 5).
   - HubSpot connector; Zapier works through webhooks and the API until a Zapier app is
     published.
   - Pitch form logo upload; reading XLSX and DOCX in Evaluate.
2. Production: storage bucket (EU) with CORS, email provider with the domain verified,
   Stripe keys and webhook (subscriptions and Checkout events), Claude API key, app
   secrets on Vercel, migrations 0000–0009 and the investor directory loaded into Neon, a
   job runner every minute, the first reviewer lead, a browser QA pass of the new pages,
   then merge to main.

## Known gaps

- Job retries (webhook backoff, evaluation draft retries) wait for the next job run. New
  jobs start right away via `after()`, but retries are only picked up by `/api/cron/jobs`,
  which Vercel Hobby runs once a day. Production needs it every minute (Vercel Pro cron or
  an external scheduler calling it with `CRON_SECRET`).
- Evaluate reads PDFs, CSV and text. XLSX and DOCX are listed as "not read" in the claims
  register and the memo until a parser dependency is approved.
- No live Claude evaluation has run yet: the pipeline is unit-tested without the network.
- Pitch forms take an accent colour but no logo: there is no public image upload purpose.
- The data room watermark deters casual sharing; a determined viewer can still capture the screen.
- Stripe payments and refunds are built against the SDK and unit-tested, not yet run
  against Stripe: test with test keys and `stripe listen --forward-to
  localhost:3000/api/stripe/webhook`.
- The second partner's blind read hides the released grade on the quality page only; the
  order page still shows it.
- `/verify/{id}` still shows signers and dates after the founder turns a link off (by
  design; it shows no report content).

## Plan catalogue (placeholder prices from the spec)

| Plan | Price | Notes |
|---|---|---|
| Free | €0 | Directory, Match top 30, Shortlist 25, Evaluate Snapshot, Sourcing top 3 |
| Founder Pro | €49/mo, €490/yr | Raise CRM, tracked links, outreach, reminders, data room 2 GB, Evaluate Pro monthly |
| Premium review | €1,500 / €2,500 / €3,500 | Per order: pre-seed / seed / Series A and later |
| Investor Pro | €79/mo, €790/yr | Portfolio, up to 50 positions, founder updates, KPIs, Evaluate Pro on inbound, hosted form |
| Investor Fund | €390/mo, €3,900/yr | + €59 per extra seat; unlimited positions, vehicles, LP reporting, roles, audit, API, embed |

## Needed from the owner

- Stripe test-mode secret key, webhook secret and price ids (`.env.local`).
- Claude access: run `ant auth login` locally, or set `ANTHROPIC_API_KEY`.
- For deployment: Vercel project, Neon database (EU), S3 or R2 bucket (EU), SMTP provider.

## Not buildable as software (spec items handled outside the app)

SOC 2, legal opinions per market, the partner administrator for SPVs, KYC and money
movement, publishing a Zapier app (needs a Zapier developer account).

## Local development

    docker compose up -d        # storage + mail
    pnpm db:migrate
    pnpm db:seed:investors
    pnpm dev:storage            # once, creates the bucket
    pnpm dev
