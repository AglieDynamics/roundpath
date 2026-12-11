# RoundPath

Raise CRM for founders and Portfolio for investors, built on one investor graph, the
Matching Engine and human-reviewed evaluations.

**Status:** the public landing page with early-access sign-up is live. The workspace app
(Raise CRM, Portfolio, paid evaluations, API and LP reporting) is being built in the four
phases set out in [`docs/PLAN.md`](docs/PLAN.md), which also records the stack decisions.

## Stack

Next.js 16 (App Router, Cache Components) · TypeScript · Postgres with Drizzle ORM ·
S3-compatible storage · SMTP email · Stripe · Claude API. Plain CSS with the brand tokens
in [`brand.md`](brand.md).

## Run it locally

Requires Node 22+, pnpm, Postgres and Docker.

```bash
pnpm install
cp .env.example .env.local      # then fill in the three generated secrets (see comments)
createdb roundpath
docker compose up -d            # S3-compatible storage (SeaweedFS) and Mailpit
pnpm dev:storage                # creates the storage bucket, once
pnpm db:migrate
pnpm db:seed:investors          # loads the 18,554-investor directory
pnpm dev                        # http://localhost:3000, mail at http://localhost:8025
```

## Scripts

| Script | What it does |
|---|---|
| `pnpm dev` / `build` / `start` | Next.js |
| `pnpm typecheck` / `lint` / `test` | TypeScript, ESLint, Vitest |
| `pnpm db:generate` | Creates a migration from changes in `src/db/schema` |
| `pnpm db:migrate` | Applies migrations to `DATABASE_URL` |
| `pnpm db:seed:investors` | Loads `data/investors.json` into the directory |

## Configuration

Every variable is listed in [`.env.example`](.env.example). Each is validated the first
time a feature reads it, so a deployment needs only the variables of the features it
uses. The landing page needs `DATABASE_URL` for early-access requests, and `SMTP_URL`,
`EMAIL_FROM` and `SALES_EMAIL` for the notification email (sent on a best-effort basis
after the request is stored).

## Deploying

Deployed on Vercel. Run `pnpm db:migrate` against the production database before or
after each deploy that adds a migration.
