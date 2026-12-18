# Changelog

All notable updates to the UNC Club Gymnastics Membership Management System.

## 2026-12-18 — Audit History, Spring Rollover & Officer CSV Tools

- **Unified Chat Channels & Officer Guide:** Replaced hardcoded TeamReach links with configurable `VITE_CHAT_CHANNELS` (`GroupMe` & `TeamReach`) across public check-in, invite toggles, `Needs Invite`, and CSV import/export, and added a collapsible **Officer Guide** drawer in `/admin`.
- **CSV Export & Dynamic CSV Importer:** Added RFC 4180 CSV export (with formula-injection neutralization) on both the main roster and competition rosters, plus a 2-step **Import CSV** modal supporting column auto-detection/remapping, treasurer label parsing (`full year`, `exec`, `exempt`, `fall only`), email-less exact-name matching, and no-downgrade dry-run previews.
- **Needs Invite Filter Chip:** Added the `Needs Invite` preset chip in `/admin` (`Approved-Active` + paid/exempt members still awaiting GroupMe or TeamReach invites).
- **Member Audit History & Revert:** Added per-member audit history drawer in `/admin` reading `member_audit_log`, computing field-level diffs (ignoring noisy sync timestamps), and providing inline-confirmed one-click revert.
- **Guarded Spring Rollover:** Added **Spring Rollover** in `/admin` with strict Spring/Fall academic-year gating, live dry-run preview (create, upgrade unpaid preserving `Approved-Active` DSE, skip already paid), and typed Spring term confirmation.
- **Workflow Foundations (DB Migration & `/admin`):** Added `dues_source`, `groupme_invited`, `teamreach_invited`, `settings.last_dse_import_at`, `settings.last_dueflow_sync_at`, trigger-backed `member_audit_log`, exempt-aware `check_in_status`, manual **+ Add Member** modal, and **Last Synced** header bar.

## 2026-12-16 — Roster Tools, Email Normalization & Phases 1–2

- **Officer Roster Filtering, Sorting & Bulk BCC:** Added preset eligibility chips (`All`, `Cleared`, `Needs Dues`, `Needs DSE`, `Incomplete`) with live counts, sortable table headers, and `Copy Emails` (Gmail BCC format with clipboard fallback) in `/admin`.
- **UNC Subdomain Email Normalization:** Standardized `@(email|ad|live).unc.edu` to `@unc.edu` via shared `email.ts` across the DSE importer, public check-in lookup (`check_in_status` RPC), and `sync-dueflow`.
- **Sync Runner & HTTP Test Suite:** Extracted `syncRunner.ts` fetch-before-write orchestration across `/v1/payments`, `/v1/store/orders`, and `/v1/members`, backed by Vitest HTTP spy, pagination stub, error-path, and dry-run tests.
- **Competition Team Management (Phase 2):** Added `competitions` and `competition_members` tables, the `/admin` **Competitions** tab, isolated DueFlow Store meet reconciliation, and secondary meet fee cards on `/`.
- **Merch & Leotards (Phase 1) & RLS Hardening:** Added `store_items` schema, `/admin` **Merch** tab, public **Merch & Leotards** section, and scoped `check_in_status(input_email)` RPC.

## 2026-12-15 — Dark Mode, Performance & Terms Manager

- **Bundle Optimization & Dark Mode:** Lazy-loaded `/admin` via `React.lazy()`, switched to native system fonts and inline SVGs, added zero-flash system-aware dark mode, and added the Carolina Blue SVG favicon (`public/favicon.svg`).
- **Store Orders Reconciliation:** Extended `sync-dueflow` to reconcile `/v1/store/orders` alongside `/v1/payments` with `@unc.edu` custom-field priority.
- **Terms & Links Manager:** Added per-semester term creation, inline editing, active-term switching, and simplified DueFlow checkout link management in `/admin`.

## 2026-12-14 — Initial Check-In, DSE Importer & DueFlow Sync

- **DueFlow Sync MVP:** Implemented the `sync-dueflow` Supabase Edge Function with cursor pagination, `memberId` resolution, `terms.start_date` cutoff filtering, and manual linking for `unmatched_payments`.
- **Public Check-In Page (`/`):** Built the mobile-first 3-step onboarding page (DSE, DueFlow dues toggleable for open gym, TeamReach code copy).
- **Officer Dashboard & DSE Importer:** Added Supabase Auth sign-in, summary cards, `dues_required` toggle, `DsePasteSource` parser, and idempotent `diffRoster` sync flagging missing members as `not_present` without deleting.
- **Database Schema & RLS:** Established PostgreSQL tables, `current_term_memberships` computed view, and Row Level Security policies.
