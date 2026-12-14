# UNC Club Gymnastics — Membership Management System

A lightweight, exception-based membership management app that reconciles **DSE** (official registration and compliance) and **DueFlow** (club dues) into a single **Supabase** database, linking them with **TeamReach** through a public member landing page (`/`) and an authenticated officer dashboard (`/admin`).

See [SPEC.md](./SPEC.md) for full architecture, schema, and build phases.

## Tech Stack

- **Frontend:** React, TypeScript, Vite (SPA hosted on Cloudflare Pages)
- **Database & Auth:** Supabase (PostgreSQL + RLS + Supabase Auth for officers)
- **Server-Side Logic:** Supabase Edge Functions (Deno/TypeScript for DueFlow API sync)

## Local Development

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and fill in your Supabase project values:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
3. Start the dev server:
   ```bash
   npm run dev
   ```
4. Run typecheck/build and linter:
   ```bash
   npm run build
   npm run lint
   ```

## Security & Data Rules

- **Minimal PII:** Only `unc_email`, `name`, `payment_emails`, `dse_status`, and `dues_status` are stored. Never store PIDs, waivers, phone numbers, emergency contacts, gender, CPR certs, or DSE role flags (`D`, `SO`).
- **No Frontend Secrets:** Never place the DueFlow Bearer token (`DUEFLOW_API_TOKEN`) or Supabase `service_role` key in Vite environment variables or frontend code.
- **No Hard Deletes on Sync:** Members missing from a DSE paste are marked `not_present` for officer review rather than deleted.

## Future Officer Handoff

When transitioning club officers each year or semester, complete the following handoff checklist:

1. **Account & Access Transfer**
   - **GitHub:** Add incoming officers as maintainers/admins on the club repository and remove graduated officers.
   - **Supabase:** Transfer or add incoming officers to the Supabase organization/project, and create/rotate officer login accounts in Supabase Auth.
   - **Cloudflare Pages:** Grant incoming officers access to the Cloudflare Pages project and verify `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` environment variables.
   - **DueFlow & TeamReach:** Transfer admin ownership in DueFlow (confirm the custom **UNC Email** checkout field stays enabled) and TeamReach (keep admin approval enabled).
2. **Secret Rotation**
   - Rotate `DUEFLOW_API_TOKEN` in Supabase Edge Function secrets if an outgoing officer had direct access.
3. **Start-of-Term Routine**
   - Add and activate the new term (e.g., `2027-SPRING`) in the database `terms` / `settings.active_term_id`.
   - Set `dues_required` to `false` during open gym, then toggle it to `true` in `/admin` once dues collection opens.
   - Run a DSE copy/paste import and DueFlow sync regularly to resolve exceptions (`not_present` or unmatched payment emails).
