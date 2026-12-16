# Changelog

All notable updates to the UNC Club Gymnastics Membership Management System.

## 2026-12-16 — Roster Tools, Email Normalization & Phases 1–2

- **Officer Roster Filtering, Sorting & Bulk BCC:** Added preset eligibility chips (`All`, `Cleared`, `Needs Dues`, `Needs DSE`, `Incomplete`) with live search-composed counts, clickable sortable column headers (`Member`, `DSE Status`, `Dues Status`), and `Copy Emails` (Gmail BCC format with clipboard fallback) in `/admin`.
- **UNC Subdomain Email Normalization:** Standardized `@(email|ad|live).unc.edu` to `@unc.edu` via shared `email.ts` across the DSE paste importer, public check-in validation, `public.check_in_status(input_email)` RPC, and `sync-dueflow`.
- **Sync Runner & HTTP Test Suite:** Extracted `syncRunner.ts` fetch-before-write orchestration so `/v1/payments`, `/v1/store/orders`, and `/v1/members` finish fetching before any DB writes occur, backed by Vitest HTTP spy, pagination stub, error-path, and dry-run tests.
- **Competition Team Management (Phase 2):** Added `competitions` and `competition_members` tables, the `/admin` **Competitions** tab, isolated DueFlow Store meet-fee reconciliation, and secondary meet fee cards on the public check-in lookup.
- **Merch & Leotards (Phase 1):** Added `store_items` schema, `/admin` **Merch** tab, and the public **Merch & Leotards** section backed by DueFlow Store drops.
- **RLS Hardening:** Replaced direct anonymous table lookups with the scoped `check_in_status(input_email)` RPC so anonymous users cannot list club members or notes.

## 2026-12-15 — Dark Mode, Performance & Terms Manager

- **Bundle Optimization & Dark Mode:** Lazy-loaded `/admin` via `React.lazy()` and `<Suspense>`, removed external font dependencies in favor of the native system font stack and inline SVGs, added zero-flash system-aware dark mode, and added the custom Carolina Blue SVG favicon (`public/favicon.svg`).
- **Store Orders Reconciliation:** Updated `sync-dueflow` to reconcile `/v1/store/orders` alongside `/v1/payments`, prioritizing `@unc.edu` custom fields on orders and line items over guest checkout emails.
- **Terms & Links Manager:** Added per-semester term creation, inline editing, active-term switching, and simplified DueFlow checkout link management in `/admin` (with DueFlow as the single source of truth for pricing).

## 2026-12-14 — Initial Check-In, DSE Importer & DueFlow Sync

- **DueFlow Sync MVP:** Implemented the `sync-dueflow` Supabase Edge Function with cursor pagination, `memberId` resolution, `terms.start_date` cutoff filtering, and manual linking for `unmatched_payments`.
- **Public Check-In Page (`/`):** Built the mobile-first 3-step onboarding page (DSE, DueFlow dues toggleable for open gym, TeamReach code copy) using `clubLinks.ts`.
- **Officer Dashboard & DSE Importer:** Added Supabase Auth sign-in, summary cards, `dues_required` toggle, `DsePasteSource` tab-separated parser, and idempotent `diffRoster` sync flagging missing members as `not_present` without deleting.
- **Database Schema & RLS:** Established PostgreSQL tables (`members`, `terms`, `term_memberships`, `settings`, `import_logs`, `unmatched_payments`), `current_term_memberships` computed view, and Row Level Security policies.
