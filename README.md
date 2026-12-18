# UNC Club Gymnastics — Membership Management System

A lightweight, exception-based membership management system that reconciles **DSE** (official registration and compliance) and **DueFlow** (club dues) into a single **Supabase** database, connecting them with **GroupMe** and **TeamReach** through a public member check-in page (`/`) and an authenticated officer dashboard (`/admin`).

See [SPEC.md](./SPEC.md) for the full technical specification and schema details, and [CHANGELOG.md](./CHANGELOG.md) for release history.

## Architecture & Tech Stack

- **Frontend:** React + TypeScript + Vite SPA hosted on **Cloudflare Pages**.
  - **Code Splitting:** `/` loads only the lightweight public check-in view (reading `settings`, active `dues_plans`, and active `store_items` directly via the PostgREST anon endpoint). `/admin` (`AdminRoute`) and all Supabase Auth, DSE/CSV importers, DueFlow sync, audit history, Spring rollover, Officer Guide, and Changelog modal UIs are lazy-loaded via `React.lazy()` and `<Suspense>` so students never download officer code.
  - **Zero-Flash Dark Mode & Assets:** System-aware dark mode (`localStorage` + `prefers-color-scheme`) applied via a pre-render `<script>` in `index.html`, native system font stack, inline SVGs, and a custom Carolina Blue (`#4B9CD3`) gymnastics favicon (`public/favicon.svg`).
- **Database & Auth:** **Supabase** (PostgreSQL with Row Level Security, trigger-backed `member_audit_log`, and Supabase Auth for officers).
  - **Terms & Links:** Terms are strictly per-semester (`2026-FALL`, `2027-SPRING`, etc.). **DueFlow** is the single source of truth for pricing; `/admin` manages active terms and checkout links only.
- **Server-Side Sync:** **Supabase Edge Function** (`supabase/functions/sync-dueflow/`) running on Deno.

## Environment Variables (`.env.local` & Cloudflare Pages)

Copy `.env.example` to `.env.local` for local development and mirror the same `VITE_*` variables in **Cloudflare Pages** → Settings → Environment variables for production builds:

- **Required:**
  - `VITE_SUPABASE_URL` — Supabase project URL
  - `VITE_SUPABASE_ANON_KEY` — Supabase public anon key
- **Optional onboarding & swappable chat channel overrides** (`src/config/clubLinks.ts`):
  - `VITE_DSE_URL` — DSE club registration URL
  - `VITE_DUEFLOW_URL` — fallback DueFlow dues checkout URL when no active `dues_plans` row is configured
  - `VITE_CHAT_CHANNELS` — comma-separated list supporting `groupme`, `teamreach`, or `groupme,teamreach` (case-insensitive; defaults to `groupme,teamreach` when unset)
  - `VITE_GROUPME_URL` — optional GroupMe join URL
  - `VITE_GROUPME_CODE` — optional copyable GroupMe code
  - `VITE_TEAMREACH_URL` — optional TeamReach join/app URL
  - `VITE_TEAMREACH_CODE` — optional copyable TeamReach group code

## Officer Features Overview (`/admin`)

- **DSE Import & DueFlow Sync:** Tab-separated DSE paste importer (flags missing rows `not_present` without deleting) and one-click **Sync DueFlow** button with a **Last DSE Import** / **Last DueFlow Sync** header bar.
- **Roster Filtering, Sorting & Bulk BCC:** Preset chips (`All`, `Cleared`, `Needs Dues`, `Needs DSE`, channel-aware `Needs Invite`, `Incomplete`), sortable columns (`Name`, `DSE Status`, `Dues Status`), `dues_source` badges/selectors (`DueFlow`, `Full Year`, `Exec`, `Manual`), per-channel invite toggles, and `Copy Emails` (Gmail BCC).
- **Manual Add & CSV Import/Export:** **+ Add Member** modal with UNC subdomain normalization, 2-step **Import CSV** modal (column mapper, treasurer labels, email-less exact name matching, no-downgrade dry-run preview), and RFC 4180 **Export CSV** on both the main roster and competition rosters.
- **Audit History / Revert & Spring Rollover:** Per-member **History** drawer reading `member_audit_log` with field-level diffs and inline-confirmed one-click revert, plus a term-gated **Spring Rollover** dry-run preview modal with typed confirmation.
- **Terms, Merch, Competitions & Docs:** **Terms & Links**, **Merch**, and **Competitions** tabs, plus the collapsible **Officer Guide** drawer in the header and build-time **Changelog** modal in the footer.

## Local Development, Migrations & Verification

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure `.env.local` (see Environment Variables above) and start the dev server:
   ```bash
   npm run dev
   ```
3. Database setup & migrations:
   - **Fresh installs:** Run [database/schema.sql](./database/schema.sql) in the Supabase SQL Editor.
   - **Live databases:** Apply incremental idempotent migrations under `database/migrations/` (e.g., [database/migrations/20261218_officer_workflows.sql](./database/migrations/20261218_officer_workflows.sql)) in a transaction (`BEGIN; ... COMMIT;`).
4. Deploy Edge Function updates:
   ```bash
   supabase functions deploy sync-dueflow
   ```
5. Run tests, linter, and production build:
   ```bash
   npm test
   npm run lint
   npm run build
   ```
   `npm test` executes all 11 Vitest suites (62 tests) covering DSE parsing and diffing, UNC subdomain normalization, public check-in validation and swappable chat channels, DueFlow sync and HTTP spy/stub/dry-run tests, roster filtering/sorting/BCC, audit diff/revert and Spring rollover, RFC 4180 CSV serialization/import, and changelog parsing.

## Security & Data Rules

- **Minimal PII:** Only `unc_email`, `name`, `payment_emails`, `dse_status`, `dues_status`, `dues_source`, and invite flags are stored. Never store PIDs, waivers, phone numbers, emergency contacts, gender, CPR certs, or DSE role flags (`D`, `SO`).
- **No Frontend Secrets:** Never place `DUEFLOW_API_TOKEN` or the Supabase `service_role` key in `VITE_*` variables or frontend code.
- **No Hard Deletes on Sync:** Members missing from an idempotent DSE paste are flagged `not_present` for officer review rather than deleted.
- **RLS & Audit Enforcement:** Authenticated officers have read/write access on membership tables and read-only `SELECT` access on append-only `member_audit_log`. `anon` may only `SELECT` non-PII `settings`, `terms`, active `dues_plans`, and active `store_items`, plus call `check_in_status(input_email)`.

## Deploying the DueFlow Edge Function

The `sync-dueflow` Edge Function runs server-side in Supabase Deno, keeps `DUEFLOW_API_TOKEN` out of the browser bundle, and reconciles `GET /v1/payments`, `GET /v1/store/orders`, and `GET /v1/members` (filtering charges earlier than `terms.start_date`, upgrading unpaid rows with `dues_source = 'dueflow'`, matching active competition orders without touching semester dues, and updating `settings.last_dueflow_sync_at`).

Required DueFlow API token scopes:
- `payments:read`
- `members:read`
- `store:read`

1. Link your local repository to your Supabase project (one time):
   ```bash
   supabase link --project-ref <your-project-ref>
   ```
2. Set the DueFlow API token secret:
   ```bash
   supabase secrets set DUEFLOW_API_TOKEN=<your-dueflow-api-token>
   ```
3. Deploy the function:
   ```bash
   supabase functions deploy sync-dueflow
   ```

## Handoff & Security

For step-by-step officer procedures, account recovery, and semester setup screenshots, refer to the club's **Google Doc Runbook** shared in the officer Drive (alongside the in-app **Officer Guide** drawer in `/admin`). **Never commit `DUEFLOW_API_TOKEN`, the Supabase `service_role` key, or `.env.local` to Git**, and never place them in `VITE_*` environment variables.

When transitioning club officers each semester or year, complete this checklist:

1. **Account & Access Transfer**
   - **GitHub:** Add incoming officers as maintainers/admins on the club repository and remove graduated officers.
   - **Supabase:** Transfer or add incoming officers to the Supabase project and create/rotate officer accounts in Supabase Auth.
   - **Cloudflare Pages:** Grant incoming officers access to the Cloudflare Pages project and verify `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_CHAT_CHANNELS`, and any `VITE_DSE_URL` / `VITE_DUEFLOW_URL` / `VITE_GROUPME_*` / `VITE_TEAMREACH_*` variables.
   - **DueFlow & Chat Platforms:** Transfer admin ownership in DueFlow (keep the custom **UNC Email** checkout field enabled and API token scopes set to `payments:read`, `members:read`, `store:read`) and active GroupMe / TeamReach groups.
2. **Secret Rotation**
   - Rotate `DUEFLOW_API_TOKEN` via `supabase secrets set` if an outgoing officer had direct access.
3. **Start-of-Semester Routine**
   - In `/admin` → **Terms & Links**, add the new semester term (e.g., `2027-FALL`) with its `start_date`, verify its DueFlow checkout link(s), and click **Set Active**.
   - In Spring, use **Spring Rollover** (gated to `YYYY-SPRING` with a matching Fall term) to carry over `Full Year`, `Exec`, and `Exempt` members after reviewing the dry-run preview.
   - Keep `dues_required` off during open gym, then toggle it on in `/admin` once dues collection opens.
