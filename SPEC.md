# UNC Club Gymnastics — Membership Management System (`SPEC.md`)

## 1. Project Overview

A lightweight, exception-based membership management system that reconciles **DSE** (official registration/compliance) and **DueFlow** (club dues) into a single database. It does not replace DSE, DueFlow, or **TeamReach**—it connects them via a simple public member landing page and an authenticated officer dashboard.

## 2. Tech Stack & Hosting

- **Frontend:** React + TypeScript + Vite (SPA, no SSR). Hosted on **Cloudflare Pages**.
- **Database & Auth:** **Supabase** (Managed PostgreSQL + Supabase Auth for officer login only).
- **Server-Side Logic:** **Supabase Edge Functions** (TypeScript/Deno) for external API calls.
- **Source Control:** GitHub (club-controlled repo).

## 3. Non-Negotiable Rules & Security

- **Minimal PII:** Store ONLY `unc_email`, `name`, `payment_emails`, `dse_status`, and `dues_status`. **NEVER** store PIDs, waivers, phone numbers, emergency contacts, gender, CPR certs, or DSE role flags (`D`, `SO`).
- **Dependency Inversion:** Abstract DSE ingestion behind a `ComplianceSource` interface (`parse(rawInput) -> NormalizedMember[]`) so copy/paste can be swapped for an authorized export/API later without touching the database or UI.
- **No Frontend Secrets:** NEVER expose the DueFlow Bearer token or Supabase `service_role` key in Vite/React code. All DueFlow API calls must run inside a Supabase Edge Function.
- **No Hard Deletes on Sync:** Members missing from a new DSE import must be flagged (`not_present` / needs review), never automatically deleted.

## 4. Database Schema Requirements (PostgreSQL / Supabase)

Enable Row Level Security (RLS) on all tables. Only authenticated officers can read/write member data; public users may only read `settings.dues_required` (for the member landing page).

- **`members`**
  - `unc_email` (TEXT, PRIMARY KEY, lowercase normalized)
  - `name` (TEXT, NOT NULL)
  - `payment_emails` (TEXT[], default `'{}'`) — for linking stray personal/parent payment emails
  - `created_at` (TIMESTAMPTZ)
- **`terms`**
  - `id` (TEXT, PRIMARY KEY, e.g., `'2027-SPRING'`, `'2026-FALL'`)
  - `name` (TEXT)
  - `is_active` (BOOLEAN)
- **`term_memberships`**
  - `id` (UUID, PRIMARY KEY)
  - `unc_email` (TEXT, FK -> `members.unc_email`)
  - `term_id` (TEXT, FK -> `terms.id`)
  - `dse_status` (TEXT — e.g., `'Approved-Active'`, `'Disapproved'`, `'Pending'`, `'not_present'`)
  - `dues_status` (TEXT — `'unpaid'`, `'paid'`, `'exempt'`)
  - `plan_type` (TEXT — `'semester'`, `'annual'`, nullable)
  - `amount_paid` (NUMERIC, nullable)
  - `last_dse_sync` (TIMESTAMPTZ)
  - UNIQUE constraint on `(unc_email, term_id)`
- **`settings`**
  - `id` (INT, PRIMARY KEY, single row `id = 1`)
  - `active_term_id` (TEXT, FK -> `terms.id`)
  - `dues_required` (BOOLEAN, default `false` for open gym)
- **`import_logs`**
  - `id` (UUID, PRIMARY KEY), `imported_by` (UUID), `created_at` (TIMESTAMPTZ), `records_processed` (INT), `new_members` (INT), `updated_members` (INT), `status_changes` (INT)

## 5. Membership Eligibility Logic

Compute `membership_status` dynamically (via SQL view or application helper):

    ACTIVE if:
      dse_status === "Approved-Active"
      AND (dues_status === "paid" OR settings.dues_required === false)

_Note: Annual payers (`plan_type = 'annual'`) should have `dues_status = 'paid'` applied to both Fall and Spring `term_memberships` rows._

## 6. DSE Copy/Paste Importer

- **Input Format:** Tab-separated (`\t`) rows copied from the DSE roster page.
- **Censored Sample:**

      FIRST LAST	GRADE	President D SO	EMAIL	PHONE	Approved-Active
      FIRST LAST	GRADE		GRADE PHONE	Disapproved

- **Parsing Rules:**
  - Do NOT rely on fixed column indices (missing roles/phones shift columns).
  - Split each line on `\t`. Extract Name from index `0`.
  - Scan remaining cells with regex to extract the email (`@unc.edu`, `@ad.unc.edu`, `@live.unc.edu`, etc.) and status (`Approved-Active`, `Disapproved`, `Pending`, etc.). Ignore Grade, Roles (`D`, `SO`), and Phone.
  - Normalize emails (trim, lowercase).
  - Deduplicate within the paste, upsert into `members` + `term_memberships`, and return a diff summary (`processed`, `updated`, `added`, `duplicates`, `status_changes`, `missing_from_import`).

## 7. DueFlow API Integration

- **Base URL:** `https://api.dueflow.co`
- **Auth:** `Authorization: Bearer <DUEFLOW_API_TOKEN>` (stored in Supabase Edge Function secrets).
- **Endpoint:** `GET /v1/payments` (paginated list of payment records).
- **Matching:** Checkout includes a required custom **UNC Email** field. Match payments primarily on that custom field; fall back to `members.payment_emails`. Unmatched payments surface in the Officer Dashboard Exceptions view for 2-click manual linking.

## 8. Views & Workflows

- **Public Member Page (`/`):**
  - Clean 3-step guide: (1) Register + Sign Waiver `[DSE Link]`, (2) Pay Club Dues `[DueFlow Link]` (labeled optional/hidden when `dues_required = false`), (3) Join **TeamReach** (instructions/code; admin approval enabled in TeamReach).
- **Officer Dashboard (`/admin`, Auth Required):**
  - Summary cards: Active, DSE Incomplete, Dues Unpaid, New Since Last Sync, Last DSE Sync timestamp.
  - `dues_required` toggle switch.
  - Exceptions table (members missing DSE or dues, plus unmatched DueFlow payments).
  - DSE Paste-to-Import panel with diff summary.
  - Member search + manual override/payment-email linking.

## 9. Build Order (Execute One Phase at a Time)

1. **Phase 1 — Repo & Tooling:** Verify `.gitignore` includes `.env*`, add a concise `README.md` (with a Future Officer Handoff section), add a `.env.example` for `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, and make the initial commit to `main`.
2. **Phase 2 — Database:** Write `database/schema.sql` with tables, constraints, computed active-status view, and RLS policies.
3. **Phase 3 — DSE Parser:** Implement `src/parser/ComplianceSource.ts` and `src/parser/dsePasteParser.ts` with unit tests covering the sample rows above, shifted columns, and duplicates.
4. **Phase 4 — Officer Dashboard MVP:** Build Supabase Auth login, DSE import UI, Exceptions list, member search, and `dues_required` toggle.
5. **Phase 5 — Member Landing Page:** Build `/` reading `dues_required` from Supabase.
6. **Phase 6 — DueFlow Sync:** Build Supabase Edge Function to poll `GET /v1/payments` and upsert `dues_status`.
