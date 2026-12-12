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

## In progress (phase 2 and 3)

- Evaluate: engine port, two-step Claude pipeline with page citations, Snapshot and Pro
  orders for founders, public /evaluate page.
- Portfolio: home, deal pipeline, deal page with signed diligence and IC memo (PDF/Word),
  Sourcing (founder listings ranked by investor thesis, weekly digest).
- Holdings: vehicles, positions and mark history, SAFE/note conversion, founder update
  links, KPIs and runway alerts, fund metrics with drill-down.
- Data room: folders, verified-email access per investor, view log, watermark, revoke.

## Next

1. Premium evaluation orders: payment, named reviewer roster, gates G1–G6 with the
   operating rules, questions thread with clock pause, release, shared reports and the
   `/verify/[id]` page, quality sampling.
2. Pitch intake: hosted form `/apply/[slug]` + embed script, validation (DNS, email
   domain, duplicates, thesis), scoring job; public API v1 with keys, scopes, 600/min
   rate limit, signed webhooks retried for 24 hours, sandbox, OpenAPI document.
3. LP side: capital calls and distributions per LP, quarterly letters and capital account
   statements (template editor, PDF archive, send log), LP portal, co-invest.
4. Production: storage bucket (EU) with CORS, email provider with the domain verified,
   Stripe keys, app secrets on Vercel, migrations and the investor directory loaded into
   Neon, then merge to main.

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
