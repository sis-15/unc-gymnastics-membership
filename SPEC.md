# UNC Club Gymnastics — Membership Management System (`SPEC.md`)

## 1. Project Overview

A lightweight, exception-based membership management system that reconciles **DSE** (official registration/compliance) and **DueFlow** (club dues) into a single database. It does not replace DSE, DueFlow, or club chat platforms (**GroupMe** / **TeamReach**)—it connects them via a fast public member check-in page (`/`) and an authenticated officer dashboard (`/admin`).

## 2. Tech Stack & Hosting

- **Frontend:** React + TypeScript + Vite (SPA, no SSR), hosted on **Cloudflare Pages**.
  - Lazy-loaded `/admin` chunk (`React.lazy()` + `<Suspense>`) so students on `/` never download officer UI, CSV tools, audit history, Officer Guide, or Supabase Auth libraries.
  - Native system font stack, inline SVGs, custom Carolina Blue (`#4B9CD3`) SVG favicon, and zero-flash system-aware dark mode.
- **Database & Auth:** **Supabase** (Managed PostgreSQL + RLS + triggers + Supabase Auth for officer login only).
- **Server-Side Logic:** **Supabase Edge Functions** (TypeScript/Deno) for external DueFlow API calls.
- **Source Control:** GitHub (club-controlled repo).

## 3. Non-Negotiable Rules & Security

- **Minimal PII:** Store ONLY `unc_email`, `name`, `payment_emails`, `dse_status`, `dues_status`, `dues_source`, and invite flags (`groupme_invited`, `teamreach_invited`). **NEVER** store PIDs, waivers, phone numbers, emergency contacts, gender, CPR certs, or DSE role flags (`D`, `SO`).
- **Dependency Inversion:** Abstract DSE ingestion behind a `ComplianceSource` interface (`parse(rawInput) -> ComplianceParseResult`) so copy/paste can be swapped for an authorized export/API later without touching the database or UI.
- **No Frontend Secrets:** NEVER expose `DUEFLOW_API_TOKEN` or the Supabase `service_role` key in Vite/React code. All DueFlow API calls run inside a Supabase Edge Function.
- **No Hard Deletes on Sync:** Members missing from a new DSE import must be flagged (`not_present`), never automatically deleted.
- **Single Source of Truth for Pricing:** DueFlow manages all dues pricing and fee schedules; this app manages per-semester terms and DueFlow checkout URLs only.

## 4. Database Schema, Audit Trail & Migrations

Consolidated fresh-install schema lives in [database/schema.sql](./database/schema.sql); incremental idempotent migrations for live databases live in `database/migrations/` (including [20261218_officer_workflows.sql](./database/migrations/20261218_officer_workflows.sql)). Row Level Security (RLS) is enabled on all tables. Authenticated officers have read/write access on operational tables and read-only `SELECT` access on `member_audit_log`; `anon` may only `SELECT` non-PII `settings`, `terms`, active `dues_plans` (`is_active = true`), and active `store_items` (`is_active = true`).

- **`members`**
  - `unc_email` (TEXT, PRIMARY KEY, lowercase normalized)
  - `name` (TEXT, NOT NULL)
  - `payment_emails` (TEXT[], default `'{}'`) — for linking personal/parent payment emails
  - `created_at` (TIMESTAMPTZ)
- **`terms`** (strictly per-semester, e.g., `'2026-FALL'`, `'2027-SPRING'`)
  - `id` (TEXT, PRIMARY KEY)
  - `name` (TEXT, NOT NULL)
  - `academic_year` (TEXT, nullable) — used to pair Fall and Spring terms for Spring Rollover
  - `start_date` (DATE, nullable) — used by `sync-dueflow` to ignore prior-term payments
  - `is_active` (BOOLEAN)
- **`dues_plans`** (per-term DueFlow checkout links)
  - `id` (UUID, PRIMARY KEY), `term_id` (TEXT, FK -> `terms.id`), `name`, `coverage` (`'semester' | 'annual'`), `base_checkout_url`, `is_active`, `sort_order`
- **`store_items`** (merch & leotard DueFlow Store drops; DueFlow owns pricing, sizing, and images)
  - `id` (UUID, PRIMARY KEY), `title`, `category` (`'merch' | 'leotard'`), `dueflow_url`, `dueflow_listing_id`, `order_deadline`, `is_active`, `sort_order`
- **`term_memberships`**
  - `id` (UUID, PRIMARY KEY)
  - `unc_email` (TEXT, FK -> `members.unc_email`)
  - `term_id` (TEXT, FK -> `terms.id`)
  - `dse_status` (TEXT — `'Approved-Active'`, `'Disapproved'`, `'Pending'`, `'not_present'`, etc.)
  - `dues_status` (TEXT — `'unpaid'`, `'paid'`, `'exempt'`)
  - `dues_source` (TEXT, nullable — `'dueflow'`, `'full_year'`, `'exec'`, `'manual'`)
  - `plan_type` (TEXT — `'semester'`, `'annual'`, nullable)
  - `amount_paid` (NUMERIC, nullable)
  - `last_dse_sync` (TIMESTAMPTZ)
  - `groupme_invited` (BOOLEAN, NOT NULL, default `false`)
  - `teamreach_invited` (BOOLEAN, NOT NULL, default `false`)
  - UNIQUE constraint on `(unc_email, term_id)`
- **`settings`**
  - `id` (INT, PRIMARY KEY, `CHECK (id = 1)`)
  - `active_term_id` (TEXT, FK -> `terms.id`)
  - `dues_required` (BOOLEAN, default `false` for open gym)
  - `last_dse_import_at` (TIMESTAMPTZ, nullable)
  - `last_dueflow_sync_at` (TIMESTAMPTZ, nullable)
- **`member_audit_log`** (append-only, trigger-backed)
  - `id` (BIGSERIAL, PRIMARY KEY), `unc_email` (TEXT), `term_id` (TEXT), `action` (`'INSERT' | 'UPDATE' | 'DELETE'`), `changed_by` (TEXT), `old_data` (JSONB), `new_data` (JSONB), `changed_at` (TIMESTAMPTZ), indexed on `(term_id, unc_email, changed_at DESC)`.
  - RLS: `authenticated` gets `SELECT` only (no direct `INSERT`/`UPDATE`/`DELETE`); `anon` has no access.
  - Trigger (`log_term_membership_audit()`, `SECURITY DEFINER`, `SET search_path = public`, `AFTER INSERT OR UPDATE OR DELETE ON term_memberships`): resolves `changed_by` from `COALESCE(NULLIF(auth.jwt() ->> 'email', ''), CASE WHEN auth.role() = 'service_role' THEN 'sync-dueflow' ELSE 'system' END)`. On `UPDATE`, skips logging when `(to_jsonb(OLD) - 'last_dse_sync' - 'updated_at') IS NOT DISTINCT FROM (to_jsonb(NEW) - 'last_dse_sync' - 'updated_at')` so routine DSE re-pastes with no real changes do not pollute the log.
- **`import_logs`**
  - `id` (UUID, PRIMARY KEY), `imported_by` (UUID), `created_at` (TIMESTAMPTZ), `records_processed` (INT), `new_members` (INT), `updated_members` (INT), `status_changes` (INT)
- **`unmatched_payments`**
  - `id` (UUID, PRIMARY KEY), `dueflow_payment_id` (TEXT, UNIQUE), `payer_email` (TEXT), `amount_paid` (NUMERIC), `plan_type` (TEXT), `paid_at` (TIMESTAMPTZ), `resolved_member_email` (TEXT, nullable FK -> `members.unc_email`), `created_at` (TIMESTAMPTZ)
- **`competitions`** & **`competition_members`**
  - `competitions`: `id` (UUID, PK), `term_id` (FK -> `terms.id`), `name`, `location`, `event_date`, `registration_deadline`, `dueflow_url`, `dueflow_listing_id`, `is_active`
  - `competition_members`: `id` (UUID, PK), `competition_id` (FK -> `competitions.id`), `unc_email` (FK -> `members.unc_email`), `payment_status` (`'unpaid' | 'paid' | 'waived'`), `amount_paid`, `events` (`TEXT[]`), `notes`, `UNIQUE (competition_id, unc_email)`
- **`current_term_memberships`** (SQL view, `security_invoker = true`)
  - Joins `term_memberships`, `members`, and `settings` on `active_term_id`, exposing `dues_source`, `groupme_invited`, `teamreach_invited`, and computed `is_active`.
- **`check_in_status(input_email TEXT)`** (`SECURITY DEFINER` RPC)
  - Normalizes UNC subdomain aliases (`@(email|ad|live).unc.edu -> @unc.edu`) and returns clearance status (`tm.dse_status = 'Approved-Active' AND (tm.dues_status IN ('paid', 'exempt') OR settings.dues_required = false)`) plus active `competitions` rows for an exact `unc_email` without exposing member lists or notes (callable by `anon` and `authenticated`).

## 5. Email Normalization & Roster Import (`DsePasteSource`)

- **Shared Email Normalizer:** `normalizeUncEmail` (`supabase/functions/sync-dueflow/email.ts`, re-exported via `src/lib/email.ts`) trims whitespace, lowercases, and collapses `@email.unc.edu`, `@ad.unc.edu`, and `@live.unc.edu` to `@unc.edu` consistently across DSE paste imports, manual member additions, public check-in lookup (`validatePublicCheckInEmail` + `check_in_status`), and `sync-dueflow`.
- **DSE Copy/Paste Input (`DsePasteSource` + `diffRoster`):**
  - Splits tab-separated (`\t`) DSE rows without assuming fixed columns; extracts Name (`index 0`), normalized UNC email, and status (`Approved-Active`, `Disapproved`, `Pending`, etc.), ignoring Grade, Roles (`D`, `SO`), and Phone.
  - Deduplicates across aliases within a paste, upserts `members` and `term_memberships`, flags absent members `not_present`, writes `import_logs`, and stamps `settings.last_dse_import_at`.

## 6. DueFlow API Integration (`sync-dueflow`)

- **Base URL & Scopes:** `https://api.dueflow.co`, authenticated via Edge Function secret `DUEFLOW_API_TOKEN` (`payments:read`, `members:read`, `store:read`).
- **Caller Auth:** `index.ts` verifies the officer's Supabase Auth JWT (`401` if unauthenticated) before invoking the `service_role` `DueFlowSyncStore`.
- **Fetch-Before-Write Orchestration (`syncRunner.ts`):** `runDueFlowSync` loads DB state and cursor-paginates (`?cursor=<nextCursor>` while `hasMore === true`) across `GET /v1/payments`, `GET /v1/store/orders`, and `GET /v1/members` via `fetchPaginatedDueFlowEndpoint` before executing any database writes, so any HTTP error (`401`, `403`, `429`, `500`) aborts cleanly with zero partial writes.
- **Reconciliation & Audit Metadata:**
  - Skips non-paid/refunded records and payments/orders earlier than `terms.start_date`.
  - Applies `normalizeUncEmail` to custom-field `@unc.edu` priority values, buyer emails, `/v1/members` records, `payment_emails`, and competition roster lookups.
  - Active competition orders update matching rostered athletes in `competition_members` (`unpaid -> paid`) without touching semester dues.
  - Upgrades unpaid `term_memberships` rows to `paid` with `dues_source = 'dueflow'` while preserving any existing `dues_source` on already-paid rows; parks unmatched payments in `unmatched_payments`; stamps `settings.last_dueflow_sync_at` on successful completion.

## 7. Public Check-In UI & Lazy-Loaded `/admin` Specs

- **Public Check-In Page (`/`):**
  - **Status Check-In Lookup:** Validates and normalizes UNC email inputs via `validatePublicCheckInEmail`, calls `check_in_status(input_email)`, displays main clearance (`paid` / `exempt` / open gym), shows enabled chat channel cards when cleared, and displays secondary competition meet cards (with **Pay Meet Fee** link when `unpaid`).
  - **3-Step Onboarding & Swappable Chat Config (`src/config/clubLinks.ts`):** (1) Register & Sign Waiver on DSE, (2) Pay Club Dues (`dues_plans` buttons or fallback `VITE_DUEFLOW_URL`, marked optional when `dues_required = false`), (3) Join active chat channel(s) configured by `VITE_CHAT_CHANNELS` (`groupme`, `teamreach`, or `groupme,teamreach`), displaying each channel's link/copyable code or `"An officer will invite you once cleared."` when unconfigured.
  - **Merch & Leotards:** Shown when active `store_items` exist, tagged `Merch` / `Leotard` with optional `Order by Mon D` deadlines and direct DueFlow Store checkout buttons.
- **Officer Dashboard (`/admin`, Auth Required, Lazy-Loaded):**
  - **Header & Reference Drawers:** Displays active term badge, **Last DSE Import** and **Last DueFlow Sync** timestamps, `dues_required` toggle, **Sync DueFlow**, **Spring Rollover**, **Officer Guide** (slide-over drawer with 6 collapsible accordions dynamically referencing active chat channels, `Esc` to close), and a subtle footer **Changelog** link opening a modal parsed from static `CHANGELOG.md?raw` (`changelogParser.ts`).
  - **Roster Filters, Sorting & Bulk Actions:** Search bar composed with preset chips (`All`, `Cleared`, `Needs Dues`, `Needs DSE`, channel-aware `Needs Invite`, `Incomplete`), clickable header sorting (`Name`, `DSE Status`, `Dues Status`), `Copy Emails (N)` for Gmail BCC with clipboard fallback, and RFC 4180 **Export CSV** (neutralizing `=`, `+`, `-`, `@` prefixes).
  - **Member Controls & Modals:** Inline `dues_status`, `dues_source` badge/selector (`DueFlow`, `Full Year`, `Exec`, `Manual`), dynamic per-channel invite toggles (`GroupMe`, `TeamReach`, retaining both DB columns across config switches), `payment_emails` linking, **+ Add Member** modal (`dse_status` defaulting to `not_present`), and per-member **History** slide-over drawer (`member_audit_log` diffs + inline-confirmed one-click revert).
  - **Dynamic CSV Importer (`ImportCsvModal.tsx`):** Step 1 uploads `.csv`, parses per RFC 4180 (`parseCsv`), auto-detects/remaps columns (`autoDetectCsvColumns`), maps treasurer labels (`full year` / `annual`, `exec` / `officer`, `paid`, `exempt`, `fall only`), and matches email-less sheets by exact case-insensitive name without inventing placeholders. Step 2 shows a dry-run preview (**New Members**, **Status Upgrades**, **Unchanged**, **Unmatched**) and guards against downgrading `paid`/`exempt` or overwriting `Approved-Active` DSE unless explicitly overridden.
  - **Guarded Spring Rollover (`SpringRolloverModal.tsx`):** Enforces a Spring (`YYYY-SPRING`) + matching academic-year Fall (`-FALL`) gate, previews **Create** (`dse_status: 'not_present'`, `dues_status: 'paid'`, preserved `dues_source`), **Upgrade** (unpaid Spring rows keeping existing `dse_status`), and **Skip** (already paid/exempt), and requires typing the exact Spring term ID before execution.
  - **Management Tabs:** **Exceptions**, **All Members**, **Terms & Links**, **Merch**, and **Competitions** (including meet roster management and RFC 4180 meet CSV export).

## 8. Handoff & Security

Refer to the club's **Google Doc Runbook** in the officer Drive (and the in-app **Officer Guide** drawer in `/admin`) for operational walkthroughs and semester rollout checklists. **Never commit `DUEFLOW_API_TOKEN`, the Supabase `service_role` key, or `.env.local`** to Git or configure them in `VITE_*` variables; store them exclusively in Supabase Edge Function secrets.
