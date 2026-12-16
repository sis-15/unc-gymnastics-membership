# UNC Club Gymnastics — Membership Management System (`SPEC.md`)

## 1. Project Overview

A lightweight, exception-based membership management system that reconciles **DSE** (official registration/compliance) and **DueFlow** (club dues) into a single database. It does not replace DSE, DueFlow, or **TeamReach**—it connects them via a fast public member check-in page (`/`) and an authenticated officer dashboard (`/admin`).

## 2. Tech Stack & Hosting

- **Frontend:** React + TypeScript + Vite (SPA, no SSR), hosted on **Cloudflare Pages**.
  - Lazy-loaded `/admin` chunk (`React.lazy()` + `<Suspense>`) so students on `/` never download officer UI or auth libraries.
  - Native system font stack, inline SVGs, custom Carolina Blue (`#4B9CD3`) SVG favicon, and zero-flash system-aware dark mode.
- **Database & Auth:** **Supabase** (Managed PostgreSQL + RLS + Supabase Auth for officer login only).
- **Server-Side Logic:** **Supabase Edge Functions** (TypeScript/Deno) for external DueFlow API calls.
- **Source Control:** GitHub (club-controlled repo).

## 3. Non-Negotiable Rules & Security

- **Minimal PII:** Store ONLY `unc_email`, `name`, `payment_emails`, `dse_status`, and `dues_status`. **NEVER** store PIDs, waivers, phone numbers, emergency contacts, gender, CPR certs, or DSE role flags (`D`, `SO`).
- **Dependency Inversion:** Abstract DSE ingestion behind a `ComplianceSource` interface (`parse(rawInput) -> ComplianceParseResult`) so copy/paste can be swapped for an authorized export/API later without touching the database or UI.
- **No Frontend Secrets:** NEVER expose `DUEFLOW_API_TOKEN` or the Supabase `service_role` key in Vite/React code. All DueFlow API calls must run inside a Supabase Edge Function.
- **No Hard Deletes on Sync:** Members missing from a new DSE import must be flagged (`not_present`), never automatically deleted.
- **Single Source of Truth for Pricing:** DueFlow manages all dues pricing and fee schedules; this app manages per-semester terms and DueFlow checkout URLs only.

## 4. Database Schema (`database/schema.sql`)

Row Level Security (RLS) is enabled on all tables. Authenticated officers have full read/write access; `anon` may only `SELECT` non-PII `settings`, `terms`, active `dues_plans` (`is_active = true`), and active `store_items` (`is_active = true`). `members`, `term_memberships`, `import_logs`, `unmatched_payments`, and `current_term_memberships` (`security_invoker = true`) are restricted to `authenticated` officers and `service_role` only.

- **`members`**
  - `unc_email` (TEXT, PRIMARY KEY, lowercase normalized)
  - `name` (TEXT, NOT NULL)
  - `payment_emails` (TEXT[], default `'{}'`) — for linking personal/parent payment emails
  - `created_at` (TIMESTAMPTZ)
- **`terms`** (strictly per-semester, e.g., `'2026-FALL'`, `'2027-SPRING'`)
  - `id` (TEXT, PRIMARY KEY)
  - `name` (TEXT, NOT NULL)
  - `academic_year` (TEXT, nullable)
  - `start_date` (DATE, nullable) — used by `sync-dueflow` to ignore prior-term payments
  - `is_active` (BOOLEAN)
- **`dues_plans`** (per-term DueFlow checkout links)
  - `id` (UUID, PRIMARY KEY)
  - `term_id` (TEXT, FK -> `terms.id`)
  - `name` (TEXT, NOT NULL)
  - `coverage` (TEXT — `'semester'` or `'annual'`)
  - `base_checkout_url` (TEXT, NOT NULL)
  - `is_active` (BOOLEAN, default `true`)
  - `sort_order` (INT, default `0`)
- **`store_items`** (merch & leotard DueFlow Store drops; DueFlow owns pricing, sizing, and images)
  - `id` (UUID, PRIMARY KEY)
  - `title` (TEXT, NOT NULL)
  - `category` (TEXT — `'merch'` or `'leotard'`)
  - `dueflow_url` (TEXT, NOT NULL)
  - `dueflow_listing_id` (TEXT, nullable)
  - `order_deadline` (DATE, nullable)
  - `is_active` (BOOLEAN, default `true`)
  - `sort_order` (INT, default `0`)
- **`term_memberships`**
  - `id` (UUID, PRIMARY KEY)
  - `unc_email` (TEXT, FK -> `members.unc_email`)
  - `term_id` (TEXT, FK -> `terms.id`)
  - `dse_status` (TEXT — `'Approved-Active'`, `'Disapproved'`, `'Pending'`, `'not_present'`, etc.)
  - `dues_status` (TEXT — `'unpaid'`, `'paid'`, `'exempt'`)
  - `plan_type` (TEXT — `'semester'`, `'annual'`, nullable)
  - `amount_paid` (NUMERIC, nullable)
  - `last_dse_sync` (TIMESTAMPTZ)
  - UNIQUE constraint on `(unc_email, term_id)`
- **`settings`**
  - `id` (INT, PRIMARY KEY, `CHECK (id = 1)`)
  - `active_term_id` (TEXT, FK -> `terms.id`)
  - `dues_required` (BOOLEAN, default `false` for open gym)
- **`import_logs`**
  - `id` (UUID, PRIMARY KEY), `imported_by` (UUID), `created_at` (TIMESTAMPTZ), `records_processed` (INT), `new_members` (INT), `updated_members` (INT), `status_changes` (INT)
- **`unmatched_payments`**
  - `id` (UUID, PRIMARY KEY), `dueflow_payment_id` (TEXT, UNIQUE), `payer_email` (TEXT), `amount_paid` (NUMERIC), `plan_type` (TEXT), `paid_at` (TIMESTAMPTZ), `resolved_member_email` (TEXT, nullable FK -> `members.unc_email`), `created_at` (TIMESTAMPTZ)
- **`competitions`** & **`competition_members`** (Phase 2)
  - `competitions`: `id` (UUID, PK), `term_id` (FK -> `terms.id`), `name`, `location`, `event_date`, `registration_deadline`, `dueflow_url`, `dueflow_listing_id`, `is_active`
  - `competition_members`: `id` (UUID, PK), `competition_id` (FK -> `competitions.id`), `unc_email` (FK -> `members.unc_email`), `payment_status` (`'unpaid' | 'paid' | 'waived'`), `amount_paid`, `events` (`TEXT[]`), `notes`, `UNIQUE (competition_id, unc_email)`
- **`current_term_memberships`** (SQL view, `security_invoker = true`)
  - Joins `term_memberships`, `members`, and `settings` on `active_term_id` and computes `is_active`.
- **`check_in_status(input_email TEXT)`** (`SECURITY DEFINER` RPC)
  - Normalizes UNC subdomain aliases (`@(email|ad|live).unc.edu -> @unc.edu`) and returns clearance status plus active `competitions` rows for an exact normalized `unc_email` without exposing member lists or notes (callable by `anon` and `authenticated`).

## 5. Membership Eligibility Logic

Computed dynamically in `current_term_memberships`:

    ACTIVE if:
      dse_status === "Approved-Active"
      AND (dues_status === "paid" OR settings.dues_required === false)

_Note: Annual payers (`plan_type = 'annual'`) have `dues_status = 'paid'` applied to both Fall and Spring `term_memberships` rows when the paired term exists in `terms`._

## 6. DSE Copy/Paste Importer

- **Input Format:** Tab-separated (`\t`) rows copied from the DSE roster page.
- **Censored Sample:**

      FIRST LAST	GRADE	President D SO	EMAIL	PHONE	Approved-Active
      FIRST LAST	GRADE		GRADE PHONE	Disapproved

- **Parsing Rules (`DsePasteSource` + `diffRoster`):**
  - Do NOT rely on fixed column indices (missing roles/phones shift columns).
  - Split each line on `\t`. Extract Name from index `0`.
  - Scan remaining cells with regex to extract the email (`@unc.edu`, `@email.unc.edu`, `@ad.unc.edu`, `@live.unc.edu`, etc.) and status (`Approved-Active`, `Disapproved`, `Pending`, etc.). Ignore Grade, Roles (`D`, `SO`), and Phone.
  - Normalize emails via the shared `normalizeUncEmail` helper (`supabase/functions/sync-dueflow/email.ts` / `src/lib/email.ts`: trim, lowercase, collapse `@(email|ad|live).unc.edu` -> `@unc.edu`), deduplicate within the paste, idempotently upsert into `members` + `term_memberships`, flag absent members as `not_present`, and log counts to `import_logs`.

## 7. DueFlow API Integration (`sync-dueflow`)

- **Base URL:** `https://api.dueflow.co`
- **Auth & Scopes:** `Authorization: Bearer <DUEFLOW_API_TOKEN>` (stored in Supabase Edge Function secrets; requires `payments:read`, `members:read`, `store:read`).
- **Caller Auth:** `index.ts` verifies the officer's Supabase Auth JWT (`401` if unauthenticated) before running with a `service_role` `DueFlowSyncStore` adapter.
- **Fetch-Before-Write Orchestration (`syncRunner.ts`):** `runDueFlowSync` loads DB state and cursor-paginates (`?cursor=<nextCursor>` while `hasMore === true`) across all three endpoints in parallel via `fetchPaginatedDueFlowEndpoint` before executing any database writes, so any HTTP error (`401`, `403`, `429`, `500`) aborts cleanly with zero partial writes:
  - `GET /v1/payments`
  - `GET /v1/store/orders`
  - `GET /v1/members` (builds `memberId -> email` lookup map)
- **Term Cutoff & Filtering:** Skips non-paid/refunded records and any record whose `paidAt` / `createdAt` is earlier than the active term's `terms.start_date`.
- **Email Normalization & Matching:** All incoming custom fields, buyer emails, `/v1/members` records, and lookup keys pass through shared `normalizeUncEmail` (`@(email|ad|live).unc.edu -> @unc.edu`, trimmed and lowercased):
  - **Store orders (`/v1/store/orders`):** Checks custom field values on the order/line items for an `@unc.edu` (or UNC subdomain alias) email first, then guest/buyer email (`buyerEmail`, `customerEmail`, `email`, `buyer.email`), then `memberId` lookup in `/v1/members`.
    - Orders whose `dueflow_listing_id` or line-item/order name matches an active competition in `competitions` update rostered athletes in `competition_members` from `unpaid` to `paid` (never downgrading `paid`/`waived` and never cross-contaminating regular semester `term_memberships`).
  - **Direct payments (`/v1/payments`):** Resolves `memberId` via `/v1/members` (falling back to payer/custom fields).
  - Matches extracted emails against `members.unc_email` first, then `members.payment_emails`. Matched members are marked `paid` in `term_memberships`; unmatched records are upserted into `unmatched_payments` for 2-click manual linking in `/admin`.

## 8. Views & Workflows

- **Public Check-In Page (`/`):**
  - **Status Check-In Lookup:** Validates and normalizes `@unc.edu` / `@email.unc.edu` / `@ad.unc.edu` / `@live.unc.edu` inputs via `validatePublicCheckInEmail` (`src/lib/publicSettings.ts`) before calling `check_in_status(input_email)` to display main practice clearance plus secondary competition meet cards (meet name, `Paid` / `Unpaid` / `Waived` status, and direct **Pay Meet Fee** button when unpaid).
  - Clean 3-step guide: (1) Register + Sign Waiver (`Open DSE`), (2) Pay Club Dues (`Pay Dues` button(s) from active `dues_plans`, collapsed to a single button if all active URLs match or falling back to `clubLinks.ts`; marked optional when `dues_required = false`), (3) Join **TeamReach** (group code + copy button; admin approval enabled).
  - **Merch & Leotards** section (shown only when at least one `store_items` row has `is_active = true`): lists drops grouped/tagged by `Merch` or `Leotard`, optional order deadline (`Order by Mon D`), and a direct **Order on DueFlow** button.
- **Officer Dashboard (`/admin`, Auth Required):**
  - Summary cards: Active Members, DSE Incomplete, Dues Unpaid, Last DSE Sync timestamp.
  - `dues_required` toggle switch and **Sync DueFlow** button.
  - DSE Paste-to-Import panel with diff summary and parse warnings.
  - **Exceptions** tab: Unmatched DueFlow payments (`Link to Member`) + members where `is_active = false`.
  - **All Members** tab: Searchable by name/email with inline `dues_status` updates and `payment_emails` linking.
  - **Terms & Links** tab: Inline-editable per-semester Term Manager (create term, edit name/year/start date, switch `active_term_id` with confirmation) and Dues Checkout Links table (add, inline edit, activate/deactivate, delete).
  - **Merch** tab: Manage `store_items` (add, inline edit, activate/deactivate, delete merch/leotard DueFlow Store drops).
  - **Competitions** tab: Manage meets for the active term (`name`, `event_date`, `dueflow_url`, `dueflow_listing_id`, `is_active`) and per-meet rosters (add/remove club members, filter `unpaid`/`paid`/`waived`, toggle `payment_status`, edit `notes`).

## 9. Planned Future Phases

1. **Phase 1 — Merchandise & Leotards (Implemented):** Added `store_items` schema + RLS, `/admin` **Merch** tab, and the public **Merch & Leotards** section backed by DueFlow Store listings.
2. **Phase 2 — Competition Team Travel & Meet Fees (Implemented):** Added `competitions`, `competition_members`, `check_in_status(input_email)` RPC, `/admin` **Competitions** tab, isolated DueFlow Store competition order reconciliation, and public meet fee status cards.

## 10. Handoff & Security

Refer to the club's **Google Doc Runbook** in the officer Drive for operational walkthroughs, account transfer steps, and semester rollout checklists. **Never commit `DUEFLOW_API_TOKEN` or the Supabase `service_role` key** to Git or configure them in `VITE_*` variables; store them exclusively in Supabase Edge Function secrets.
