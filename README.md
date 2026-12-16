# UNC Club Gymnastics — Membership Management System

A lightweight, exception-based membership management system that reconciles **DSE** (official registration and compliance) and **DueFlow** (club dues) into a single **Supabase** database, connecting them with **TeamReach** through a public member check-in page (`/`) and an authenticated officer dashboard (`/admin`).

See [SPEC.md](./SPEC.md) for the full technical specification and schema details.

## Architecture & Tech Stack

- **Frontend:** React + TypeScript + Vite SPA hosted on **Cloudflare Pages**.
  - **Code Splitting:** `/` loads only the lightweight public check-in view (reading `settings` and active `dues_plans` directly via the PostgREST anon endpoint). `/admin` (`AdminRoute`) and all Supabase Auth, DSE importer, DueFlow sync, and management UIs are lazy-loaded via `React.lazy()` and `<Suspense>` so students never download admin code.
  - **Zero-Flash Dark Mode & Assets:** System-aware dark mode (`localStorage` + `prefers-color-scheme`) applied via a pre-render `<script>` in `index.html`, native system font stack, inline SVGs, and a custom Carolina Blue (`#4B9CD3`) gymnastics favicon (`public/favicon.svg`).
- **Database & Auth:** **Supabase** (PostgreSQL with Row Level Security + Supabase Auth for officers).
  - **Terms & Links:** Terms are strictly per-semester (`2027-SPRING`, `2027-FALL`, etc.). **DueFlow** is the single source of truth for pricing; `/admin` manages active terms and checkout links only.
- **Server-Side Sync:** **Supabase Edge Function** (`supabase/functions/sync-dueflow/`) running on Deno.

## Local Development

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and configure the `VITE_*` environment variables (also set in **Cloudflare Pages** → Settings → Environment variables for production builds):
   - **Required:**
     - `VITE_SUPABASE_URL` — Supabase project URL
     - `VITE_SUPABASE_ANON_KEY` — Supabase public anon key
   - **Optional overrides** (fall back to `src/config/clubLinks.ts` defaults if omitted):
     - `VITE_DSE_URL` — DSE club registration URL
     - `VITE_DUEFLOW_URL` — fallback DueFlow dues link when no active `dues_plans` exist
     - `VITE_TEAMREACH_URL` — TeamReach join/app URL
     - `VITE_TEAMREACH_CODE` — TeamReach group code
3. Start the dev server:
   ```bash
   npm run dev
   ```
4. Deploy backend functions when updating `supabase/functions/sync-dueflow/`:
   ```bash
   supabase functions deploy sync-dueflow
   ```
5. Run tests, linter, and production build:
   ```bash
   npm test
   npm run lint
   npm run build
   ```
   `npm test` runs the Vitest suite covering DSE paste parsing and roster diffing, public check-in validation and checkout links, DueFlow payment/store/competition matching, and HTTP spy/stub/dry-run tests (`syncRunner.ts` pagination, error aborts, and fake-DB reconciliation).

## Security & Data Rules

- **Minimal PII:** Only `unc_email`, `name`, `payment_emails`, `dse_status`, and `dues_status` are stored. Never store PIDs, waivers, phone numbers, emergency contacts, gender, CPR certs, or DSE role flags (`D`, `SO`).
- **No Frontend Secrets:** Never place `DUEFLOW_API_TOKEN` or the Supabase `service_role` key in Vite environment variables or frontend code.
- **No Hard Deletes on Sync:** Members missing from an idempotent DSE paste are flagged `not_present` for officer review rather than deleted.
- **RLS Enforcement:** Authenticated officers have full read/write access; `anon` may only `SELECT` non-PII `settings`, `terms`, active `dues_plans` (`is_active = true`), and active `store_items` (`is_active = true`), plus call the scoped `check_in_status(input_email)` RPC for exact-email check-in lookup. `members`, `term_memberships`, `competitions`, `competition_members`, `import_logs`, `unmatched_payments`, and `current_term_memberships` are blocked from `anon` table reads.

## Deploying the DueFlow Edge Function

The `sync-dueflow` Edge Function runs server-side in Supabase Deno, keeps `DUEFLOW_API_TOKEN` out of the browser bundle, and reconciles both `GET /v1/payments` and `GET /v1/store/orders` (using `/v1/members` for `memberId` lookups, `terms.start_date` to filter out prior-term charges, and `competitions.dueflow_listing_id` / meet name matching to upgrade rostered competition athletes from `unpaid` to `paid` without cross-contaminating semester dues).

Your DueFlow API token requires the following scopes:
- `payments:read`
- `members:read`
- `store:read`

1. Link your local repository to your Supabase project (one time):
   ```bash
   supabase link --project-ref <your-project-ref>
   ```
2. Set the DueFlow API token as an Edge Function secret:
   ```bash
   supabase secrets set DUEFLOW_API_TOKEN=<your-dueflow-api-token>
   ```
3. Deploy the function:
   ```bash
   supabase functions deploy sync-dueflow
   ```

## Handoff & Security

For step-by-step officer procedures, account recovery, and semester setup screenshots, refer to the club's **Google Doc Runbook** shared in the officer Drive. **Never commit `DUEFLOW_API_TOKEN`, the Supabase `service_role` key, or `.env.local` to Git**, and never place them in `VITE_*` environment variables.

When transitioning club officers each semester or year, complete this checklist:

1. **Account & Access Transfer**
   - **GitHub:** Add incoming officers as maintainers/admins on the club repository and remove graduated officers.
   - **Supabase:** Transfer or add incoming officers to the Supabase project and create/rotate officer accounts in Supabase Auth.
   - **Cloudflare Pages:** Grant incoming officers access to the Cloudflare Pages project and verify `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and any optional `VITE_DSE_URL` / `VITE_DUEFLOW_URL` / `VITE_TEAMREACH_URL` / `VITE_TEAMREACH_CODE` overrides.
   - **DueFlow & TeamReach:** Transfer admin ownership in DueFlow (ensure the custom **UNC Email** checkout field stays enabled and API token scopes include `payments:read`, `members:read`, `store:read`) and TeamReach (keep admin approval enabled).
2. **Secret Rotation**
   - Rotate `DUEFLOW_API_TOKEN` via `supabase secrets set` if an outgoing officer had direct access.
3. **Start-of-Semester Routine**
   - In `/admin` → **Terms & Links**, add the new semester term (e.g., `2027-FALL`) with its `start_date`, add/verify its DueFlow checkout link(s), and click **Set Active**.
   - Keep `dues_required` off during open gym, then toggle it on in `/admin` once dues collection opens.
   - Run DSE copy/paste imports and **Sync DueFlow** regularly to resolve exceptions (`not_present` or unmatched payment emails).
