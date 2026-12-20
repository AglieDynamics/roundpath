# Deploying RoundPath

The runbook for putting RoundPath into production in the EU. Work through the steps in order;
each one ends with what to copy into Vercel. Every environment variable the app reads is in
`src/lib/env.ts` and is validated the first time a feature uses it, so a missing value shows up
as a clear error on the page that needs it.

You need: the domain (roundpath.tech), and accounts at Vercel, Neon, AWS or Cloudflare, an
email provider, Stripe and Anthropic. Keep every secret in a password manager; none of them
belong in the repository, which is public.

## 1. Legal details

1. Fill in every value in `[square brackets]` in `src/lib/legal.ts`: the company name and legal
   form, address, managing directors, register, VAT ID, phone, data protection authority,
   governing law and courts. Set `dataProtectionOfficer` if you appoint one.
2. In the same file, name the storage and email providers you choose in steps 4 and 5 in
   `PROCESSORS`, and set `BACKUP_RETENTION_DAYS` to your Neon restore window (step 3).
3. Create the mailboxes the pages publish: `hello@roundpath.tech` and `privacy@roundpath.tech`
   (or change `email` and `privacyEmail`).
4. Have a lawyer review `/privacy`, `/terms` and `/imprint` before launch, then set
   `LEGAL_LAST_UPDATED` to the day they go live.

## 2. Vercel project

1. Import the GitHub repository. The Next.js app is the repository root, so leave Root
   Directory empty. Framework preset Next.js; the install and build commands are the defaults
   (`pnpm install`, `next build`). Node.js 22.x or later.
2. Settings → Functions → Function Region: **Frankfurt, Germany (fra1)**. Functions then run
   next to the database and the data stays in the EU, as the privacy policy says.
3. Settings → Domains: add `roundpath.tech` (and `www.roundpath.tech` redirecting to it).
4. Plan: Vercel's Hobby plan is for non-commercial use. A product that takes payments needs
   Pro, which also allows a job runner every minute (step 9).
5. Settings → Environment Variables: add the variables below for **Production**. Builds read
   `APP_URL` too (robots.txt and the sitemap are generated at build time), so add it before
   the first production build. For Preview, use a separate Neon branch and Stripe test keys,
   or leave Preview without variables.

| Variable | Value and where it comes from |
|---|---|
| `NODE_ENV` | Set by Vercel. Don't add it. |
| `APP_URL` | `https://roundpath.tech`, no trailing slash. Used in emails, sign-in, robots.txt and the sitemap. |
| `DATABASE_URL` | Neon's **pooled** connection string (step 3). |
| `BETTER_AUTH_SECRET` | `openssl rand -base64 32`. Changing it later signs everyone out. |
| `APP_ENCRYPTION_KEY` | `openssl rand -base64 32`. Never change it after launch: it decrypts webhook signing secrets and connected-account tokens. |
| `CRON_SECRET` | `openssl rand -hex 24`. The same value goes into GitHub (step 9). |
| `S3_ENDPOINT` | AWS: leave unset. R2: `https://<account-id>.eu.r2.cloudflarestorage.com` (step 4). |
| `S3_REGION` | AWS: `eu-central-1`. R2: `auto`. |
| `S3_BUCKET` | The bucket name (step 4). |
| `S3_ACCESS_KEY_ID` | The bucket's access key id (step 4). |
| `S3_SECRET_ACCESS_KEY` | The bucket's secret key (step 4). |
| `S3_FORCE_PATH_STYLE` | AWS: `false`. R2: `true`. |
| `SMTP_URL` | `smtps://USER:PASSWORD@HOST:465` from your email provider (step 5). URL-encode special characters in the password. |
| `EMAIL_FROM` | `RoundPath <hello@roundpath.tech>`, on the domain you verify in step 5. |
| `SALES_EMAIL` | The inbox for early access and demo requests, e.g. `sales@roundpath.tech`. |
| `STRIPE_SECRET_KEY` | Stripe → Developers → API keys → secret key (`sk_live_…`) (step 6). |
| `STRIPE_WEBHOOK_SECRET` | The webhook endpoint's signing secret (`whsec_…`) (step 6). |
| `STRIPE_PRICE_FOUNDER_PRO_MONTH` | Price id (`price_…`) from step 6. |
| `STRIPE_PRICE_FOUNDER_PRO_YEAR` | Price id from step 6. |
| `STRIPE_PRICE_INVESTOR_PRO_MONTH` | Price id from step 6. |
| `STRIPE_PRICE_INVESTOR_PRO_YEAR` | Price id from step 6. |
| `STRIPE_PRICE_INVESTOR_FUND_MONTH` | Price id from step 6. |
| `STRIPE_PRICE_INVESTOR_FUND_YEAR` | Price id from step 6. |
| `STRIPE_PRICE_INVESTOR_FUND_SEAT_MONTH` | Price id from step 6. |
| `STRIPE_PRICE_INVESTOR_FUND_SEAT_YEAR` | Price id from step 6. |
| `ANTHROPIC_API_KEY` | Claude Console API key (step 7). |
| `ANTHROPIC_MODEL` | Leave unset to use `claude-opus-5-5`. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | See "Google, Microsoft and HubSpot". Leave unset until then. |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT_ID` | See "Google, Microsoft and HubSpot". `MICROSOFT_TENANT_ID` defaults to `common`. |
| `HUBSPOT_CLIENT_ID`, `HUBSPOT_CLIENT_SECRET` | See "Google, Microsoft and HubSpot". |

Stripe, Claude and the Google, Microsoft and HubSpot pairs are optional to start: the features
that need them stay off until they are set.

## 3. Neon database

1. Create a Neon project in **AWS Europe Central 1 (Frankfurt)**, Postgres 17. Or add Neon
   through Vercel's integration, which creates the project and sets the variables for you.
2. Copy two connection strings from Connect:
   - the **pooled** one (host contains `-pooler`) into Vercel as `DATABASE_URL`;
   - the **direct** one, `DATABASE_URL_UNPOOLED`, which you only use from your own machine for
     the commands below (migrations need a direct connection). The app doesn't read it.
3. Apply the migrations from your local checkout. The scripts load `.env.local` when it exists,
   and a variable you set on the command line wins over it:

       DATABASE_URL="$DATABASE_URL_UNPOOLED" pnpm db:migrate

   Run it again before (or right after) every deploy that adds a file to `src/db/migrations`.
4. Load the investor directory. `data/investors.json` isn't in the repository: copy it into
   `data/` first. The load is idempotent, so you can run it again to update the directory.

       DATABASE_URL="$DATABASE_URL_UNPOOLED" pnpm db:seed:investors

5. In the project settings, set the restore window (history retention), and keep
   `BACKUP_RETENTION_DAYS` in `src/lib/legal.ts` the same.

## 4. Storage bucket in the EU

Pick one. Uploads go straight from the browser to the bucket with presigned URLs, and files
open through short redirects to presigned URLs, so the bucket needs the CORS rule below.

**AWS S3**

1. Create a bucket in `eu-central-1`. Keep "Block all public access" on and default
   encryption (SSE-S3) on. Leave versioning off, so deleting a workspace deletes its files.
2. Create an IAM user for the app with this policy, then an access key for it:

       {
         "Version": "2012-10-17",
         "Statement": [
           {
             "Effect": "Allow",
             "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
             "Resource": "arn:aws:s3:::YOUR-BUCKET/*"
           }
         ]
       }

3. Vercel: `S3_REGION=eu-central-1`, `S3_FORCE_PATH_STYLE=false`, no `S3_ENDPOINT`.

**Cloudflare R2**

1. Create a bucket with location **Jurisdiction: European Union**.
2. Create an R2 API token with "Object Read & Write" for that bucket only.
3. Vercel: `S3_ENDPOINT=https://<account-id>.eu.r2.cloudflarestorage.com` (note the `.eu.`),
   `S3_REGION=auto`, `S3_FORCE_PATH_STYLE=true`.

**CORS rule** (S3: Permissions → CORS; R2: Settings → CORS policy). Use the exact origin of
`APP_URL`; add `https://www.roundpath.tech` only if the app is also served there.

    [
      {
        "AllowedOrigins": ["https://roundpath.tech"],
        "AllowedMethods": ["PUT", "GET", "HEAD"],
        "AllowedHeaders": ["content-type"],
        "ExposeHeaders": ["ETag"],
        "MaxAgeSeconds": 3600
      }
    ]

PUT is the direct upload. GET and HEAD are for the deck and data room viewers, which fetch the
file through a redirect to the bucket.

## 5. Email

1. Choose an SMTP provider that processes mail in the EU (for example Amazon SES in
   eu-central-1, Brevo, Mailjet or Scaleway). Create SMTP credentials and set `SMTP_URL`.
2. Verify the sending domain `roundpath.tech` with the provider and add its DNS records:
   - **SPF**: one TXT record on the sending (or custom MAIL FROM / return-path) domain, e.g.
     `v=spf1 include:<provider's include> ~all`. Merge with any existing SPF record; a domain
     may have only one.
   - **DKIM**: the CNAME or TXT records the provider gives you.
   - **DMARC**: TXT on `_dmarc.roundpath.tech`. Start with
     `v=DMARC1; p=none; rua=mailto:dmarc@roundpath.tech`, and once reports show SPF and DKIM
     passing, tighten to `p=quarantine` (then `p=reject`).
3. Set `EMAIL_FROM` to an address on that domain and `SALES_EMAIL` to the inbox for requests.
4. Send yourself a password reset and check the headers show `spf=pass`, `dkim=pass` and
   `dmarc=pass`.

## 6. Stripe

Do this in test mode first (test keys in Preview or locally, with
`stripe listen --forward-to localhost:3000/api/stripe/webhook`), then repeat it in live mode
for Production.

1. Activate the account with the company details from step 1, and add the public URLs of the
   terms and privacy policy under Settings → Business → Public details.
2. Products and prices, in EUR, recurring, with tax behaviour **exclusive** (prices exclude
   VAT). The amounts are the ones in `src/lib/plans.ts`; if you change a price, change it
   there too, since the pricing page shows those numbers.

   | Variable | Product | Price |
   |---|---|---|
   | `STRIPE_PRICE_FOUNDER_PRO_MONTH` | Founder Pro | €49 per month |
   | `STRIPE_PRICE_FOUNDER_PRO_YEAR` | Founder Pro | €490 per year |
   | `STRIPE_PRICE_INVESTOR_PRO_MONTH` | Investor Pro | €79 per month |
   | `STRIPE_PRICE_INVESTOR_PRO_YEAR` | Investor Pro | €790 per year |
   | `STRIPE_PRICE_INVESTOR_FUND_MONTH` | Investor Fund (includes 5 seats) | €390 per month |
   | `STRIPE_PRICE_INVESTOR_FUND_YEAR` | Investor Fund (includes 5 seats) | €3,900 per year |
   | `STRIPE_PRICE_INVESTOR_FUND_SEAT_MONTH` | Investor Fund extra seat | €59 per month, per unit |
   | `STRIPE_PRICE_INVESTOR_FUND_SEAT_YEAR` | Investor Fund extra seat | €590 per year, per unit |

   Premium evaluations (€1,500 pre-seed, €2,500 seed, €3,500 Series A and later) need no
   price ids: the app creates the price at checkout.
3. **Stripe Tax**: Settings → Tax. Add the head office address, the registrations you hold
   (your country, and the EU One-Stop Shop if you sell to other EU countries), default tax
   behaviour exclusive, and the product tax code for SaaS for business use. Then turn Tax on.
   Plan checkout always asks Stripe for tax; Premium checkout adds it when Tax is active.
4. **Customer Portal**: Settings → Billing → Customer portal. Turn on invoice history, payment
   method updates, billing address and tax ID updates, and cancellation at the end of the
   period. Turn off switching plans and changing quantities: the app does those itself.
   Add the terms and privacy URLs.
5. **Webhook**: Developers → Webhooks → add endpoint `https://roundpath.tech/api/stripe/webhook`,
   API version `2026-11-18.endive` (the one the Stripe SDK in this app uses), with exactly these
   events (the ones `src/lib/billing/webhook.ts` handles):
   - `checkout.session.completed`
   - `checkout.session.async_payment_succeeded`
   - `checkout.session.async_payment_failed`
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.payment_failed`

   Copy its signing secret into `STRIPE_WEBHOOK_SECRET`.
6. Copy the secret key into `STRIPE_SECRET_KEY` and redeploy.

## 7. Claude API

1. In the Claude Console, create a workspace for production, set a monthly spend limit, and
   create an API key in it.
2. Set `ANTHROPIC_API_KEY` in Vercel. Leave `ANTHROPIC_MODEL` unset.

Anthropic's commercial terms exclude training on API data, which the privacy policy relies on.

## 8. First reviewer lead

Premium reviews need at least one review lead on the roster.

1. The lead signs up at `https://roundpath.tech/sign-up` and confirms their email.
2. From your local checkout:

       DATABASE_URL="$DATABASE_URL_UNPOOLED" pnpm review:add lead@roundpath.tech partner --lead

3. They open `/review`; from there leads add the rest of the roster in the console.

## 9. Job runner

Background jobs (emails, scoring, webhook retries, reminders) start right away when they are
queued, but retries and scheduled work only run when something calls `/api/cron/jobs` with
`Authorization: Bearer $CRON_SECRET`. `vercel.json` already calls `/api/cron/daily` at 06:00
UTC (digests, reminders, clean-up) and `/api/cron/jobs` once a day, which is all Vercel Hobby
allows.

**GitHub Actions, every 5 minutes** (`.github/workflows/jobs-cron.yml`):

1. GitHub → the repository → Settings → Secrets and variables → Actions.
2. Variables: add `APP_URL` = `https://roundpath.tech`.
3. Secrets: add `CRON_SECRET` with the same value as in Vercel.
4. Actions → "Job runner" → Run workflow, and check the run shows `HTTP 200`.

The workflow skips itself while either value is missing, and fails on any answer other than
2xx, so a broken runner shows as a failed run. GitHub runs schedules on a best-effort basis
(they can start a few minutes late) and pauses them in a public repository after 60 days
without commits.

**Vercel Pro, every minute** (the better option once on Pro): in `vercel.json` change the
`/api/cron/jobs` schedule to `"* * * * *"`, deploy, then turn the GitHub workflow off (Actions →
"Job runner" → Disable workflow, or delete the `APP_URL` variable). Vercel sends the
`CRON_SECRET` header itself.

## 10. Smoke test after each production deploy

- [ ] `https://roundpath.tech/api/health` answers `200` with `{"ok":true,"db":"ok"}`.
- [ ] `/robots.txt` lists the private paths and `Sitemap: https://roundpath.tech/sitemap.xml`;
      the sitemap's URLs start with `https://roundpath.tech`.
- [ ] `/privacy`, `/terms` and `/imprint` show no `[square bracket]` placeholders, and the
      footer links reach them.
- [ ] A made-up URL shows the RoundPath "page isn’t here" screen.
- [ ] Sign up with a real address: the confirmation email arrives and passes SPF, DKIM and DMARC.
- [ ] Create a founder workspace, start the trial and upload a deck (tests the bucket and CORS).
      Open a tracked link to it in a private window (tests the viewer's GET through the redirect).
- [ ] Share a data room with your other address; the 6-digit code email arrives.
- [ ] Run an Evaluate Snapshot on the deck; the draft finishes (tests the Claude key and jobs).
- [ ] Billing: buy a plan (test card first), see the webhook delivered with 200 in Stripe, the
      plan in Settings → Billing, and the Customer Portal open from there.
- [ ] The latest "Job runner" run in GitHub Actions (or the Vercel cron log) shows `HTTP 200`;
      calling `/api/cron/jobs` without the header answers `401`.
- [ ] The deployment's functions run in `fra1` (Vercel → Deployment → Functions).
- [ ] Delete the test workspace in its settings and the test account on `/account`; the bucket
      no longer has objects under `workspaces/<workspace id>/`.

## Google, Microsoft and HubSpot

Each integration stays hidden until its two variables are set in Vercel (and in `.env.local`
for local work). `APP_URL` below is your production address, e.g. `https://roundpath.tech`;
register the `http://localhost:3000` versions too if you want to test locally.

### Google: "Continue with Google" and Gmail outreach sync

1. In Google Cloud, create a project, enable the **Gmail API**, and create an **OAuth client
   ID** of type *Web application* with the authorised JavaScript origin `APP_URL`.
2. Authorised redirect URIs:
   - `APP_URL/api/auth/callback/google` (sign-in)
   - `APP_URL/api/integrations/google/callback` (Gmail connection)
3. OAuth consent screen: app name, support email, the privacy policy `APP_URL/privacy` and terms
   `APP_URL/terms`, and the scopes `openid`, `email`, `profile` and
   `https://www.googleapis.com/auth/gmail.metadata` (headers only; RoundPath never reads bodies).
4. `gmail.metadata` is a restricted scope. Until Google verifies the app (including the yearly
   CASA security assessment), only test users you list on the consent screen (up to 100) can
   connect Gmail, and they see an "unverified app" screen. Sign-in with Google doesn't need
   that verification. Start the verification early: it takes weeks.
5. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

### Microsoft: "Continue with Microsoft" and Outlook outreach sync

1. In Microsoft Entra, create an **App registration** for *accounts in any organizational
   directory and personal Microsoft accounts* (keep `MICROSOFT_TENANT_ID=common`), platform
   *Web*.
2. Redirect URIs:
   - `APP_URL/api/auth/callback/microsoft` (sign-in)
   - `APP_URL/api/integrations/microsoft/callback` (Outlook connection)
3. API permissions (Microsoft Graph, delegated): `openid`, `email`, `profile`, `offline_access`,
   `User.Read`, `Mail.ReadBasic`.
4. Token configuration: add the ID token optional claims `email`, `verified_primary_email` and
   `verified_secondary_email`. Without them Microsoft sign-in can't create or link accounts.
5. Complete **publisher verification**, so people outside your own tenant can consent.
6. Create a client secret, note its expiry date in your calendar (it stops working then), and
   set `MICROSOFT_CLIENT_ID` and `MICROSOFT_CLIENT_SECRET`.

People who turned on two-factor are asked to use email and password: the two-factor check
doesn't run on Google or Microsoft sign-in. Disconnecting Outlook deletes RoundPath's tokens;
Microsoft has no API for an app to remove its own consent, so the page tells the person to
remove RoundPath in their Microsoft account. Gmail access is revoked at Google.

### HubSpot: deal sync for Investor Fund workspaces

1. In a HubSpot developer account, create a **public app**.
2. Redirect URL: `APP_URL/api/integrations/hubspot/callback`.
3. Required scopes: `crm.objects.deals.read`, `crm.objects.deals.write`,
   `crm.objects.companies.read`, `crm.objects.companies.write`, `crm.objects.contacts.write`,
   `oauth`.
4. Set `HUBSPOT_CLIENT_ID` and `HUBSPOT_CLIENT_SECRET`.

Owners connect under Settings → HubSpot, pick the deal pipeline and map each RoundPath stage.
Sync is one way, RoundPath to HubSpot. Disconnecting keeps the HubSpot data but forgets the
links, so connecting again later creates new HubSpot deals; the app stays installed in the
portal until someone uninstalls it there.
