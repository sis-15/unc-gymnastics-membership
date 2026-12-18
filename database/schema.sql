-- UNC Club Gymnastics — Membership Management System
-- Consolidated Database Schema, Computed View, Seed Data, RLS & Grants
-- Target: PostgreSQL / Supabase

-- ============================================================================
-- 1. TABLES
-- ============================================================================

-- Core member directory (Minimal PII only: unc_email, name, payment_emails)
CREATE TABLE IF NOT EXISTS public.members (
  unc_email TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  payment_emails TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT members_unc_email_normalized CHECK (
    unc_email = lower(btrim(unc_email)) AND unc_email <> ''
  ),
  CONSTRAINT members_name_nonempty CHECK (btrim(name) <> '')
);

-- Academic terms (strictly per-semester, e.g., '2026-FALL', '2027-SPRING')
CREATE TABLE IF NOT EXISTS public.terms (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  academic_year TEXT,
  start_date DATE,
  is_active BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT terms_id_nonempty CHECK (btrim(id) <> ''),
  CONSTRAINT terms_name_nonempty CHECK (btrim(name) <> '')
);

-- Safe idempotent column additions for databases initialized before Terms & Links
ALTER TABLE public.terms ADD COLUMN IF NOT EXISTS academic_year TEXT;
ALTER TABLE public.terms ADD COLUMN IF NOT EXISTS start_date DATE;

-- Per-term DSE compliance and club dues state for each member
CREATE TABLE IF NOT EXISTS public.term_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  unc_email TEXT NOT NULL REFERENCES public.members (unc_email) ON DELETE RESTRICT ON UPDATE CASCADE,
  term_id TEXT NOT NULL REFERENCES public.terms (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  dse_status TEXT NOT NULL DEFAULT 'not_present',
  dues_status TEXT NOT NULL DEFAULT 'unpaid',
  dues_source TEXT,
  plan_type TEXT,
  amount_paid NUMERIC(10, 2),
  last_dse_sync TIMESTAMPTZ,
  groupme_invited BOOLEAN NOT NULL DEFAULT false,
  teamreach_invited BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT term_memberships_unique_member_term UNIQUE (unc_email, term_id),
  CONSTRAINT term_memberships_dues_status_check CHECK (
    dues_status IN ('unpaid', 'paid', 'exempt')
  ),
  CONSTRAINT term_memberships_dues_source_check CHECK (
    dues_source IS NULL OR dues_source IN ('dueflow', 'full_year', 'exec', 'manual')
  ),
  CONSTRAINT term_memberships_plan_type_check CHECK (
    plan_type IS NULL OR plan_type IN ('semester', 'annual')
  ),
  CONSTRAINT term_memberships_amount_paid_check CHECK (
    amount_paid IS NULL OR amount_paid >= 0
  )
);

ALTER TABLE public.term_memberships ADD COLUMN IF NOT EXISTS dues_source TEXT;
ALTER TABLE public.term_memberships DROP CONSTRAINT IF EXISTS term_memberships_dues_source_check;
ALTER TABLE public.term_memberships
  ADD CONSTRAINT term_memberships_dues_source_check CHECK (
    dues_source IS NULL OR dues_source IN ('dueflow', 'full_year', 'exec', 'manual')
  );
ALTER TABLE public.term_memberships ADD COLUMN IF NOT EXISTS groupme_invited BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.term_memberships ADD COLUMN IF NOT EXISTS teamreach_invited BOOLEAN NOT NULL DEFAULT false;

-- Per-term DueFlow checkout links (DueFlow is the single source of truth for pricing)
CREATE TABLE IF NOT EXISTS public.dues_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  term_id TEXT NOT NULL REFERENCES public.terms (id) ON DELETE CASCADE ON UPDATE CASCADE,
  name TEXT NOT NULL,
  coverage TEXT NOT NULL DEFAULT 'semester',
  base_amount NUMERIC(10, 2) CHECK (base_amount IS NULL OR base_amount >= 0),
  late_amount NUMERIC(10, 2) CHECK (late_amount IS NULL OR late_amount >= 0),
  increase_after_weeks INT CHECK (increase_after_weeks IS NULL OR increase_after_weeks >= 0),
  increase_date_override DATE,
  base_checkout_url TEXT NOT NULL,
  late_checkout_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT dues_plans_name_nonempty CHECK (btrim(name) <> ''),
  CONSTRAINT dues_plans_coverage_check CHECK (coverage IN ('semester', 'annual')),
  CONSTRAINT dues_plans_base_url_nonempty CHECK (btrim(base_checkout_url) <> '')
);

-- Allow inserts without base_amount when DueFlow manages pricing directly
ALTER TABLE public.dues_plans ALTER COLUMN base_amount DROP NOT NULL;

-- Single-row global application settings (id = 1 enforced)
CREATE TABLE IF NOT EXISTS public.settings (
  id INT PRIMARY KEY DEFAULT 1,
  active_term_id TEXT NOT NULL REFERENCES public.terms (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  dues_required BOOLEAN NOT NULL DEFAULT false,
  last_dse_import_at TIMESTAMPTZ,
  last_dueflow_sync_at TIMESTAMPTZ,
  CONSTRAINT settings_single_row CHECK (id = 1)
);

ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS last_dse_import_at TIMESTAMPTZ;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS last_dueflow_sync_at TIMESTAMPTZ;

-- Append-only trigger-backed audit log for term_memberships changes
CREATE TABLE IF NOT EXISTS public.member_audit_log (
  id BIGSERIAL PRIMARY KEY,
  unc_email TEXT NOT NULL,
  term_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
  changed_by TEXT NOT NULL,
  old_data JSONB,
  new_data JSONB,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Audit log for DSE copy/paste imports
CREATE TABLE IF NOT EXISTS public.import_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  imported_by UUID DEFAULT auth.uid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  records_processed INT NOT NULL DEFAULT 0 CHECK (records_processed >= 0),
  new_members INT NOT NULL DEFAULT 0 CHECK (new_members >= 0),
  updated_members INT NOT NULL DEFAULT 0 CHECK (updated_members >= 0),
  status_changes INT NOT NULL DEFAULT 0 CHECK (status_changes >= 0)
);

-- Stray DueFlow payments awaiting manual officer linking in the Exceptions view
CREATE TABLE IF NOT EXISTS public.unmatched_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dueflow_payment_id TEXT NOT NULL UNIQUE,
  payer_email TEXT NOT NULL,
  amount_paid NUMERIC(10, 2),
  plan_type TEXT,
  paid_at TIMESTAMPTZ NOT NULL,
  resolved_member_email TEXT REFERENCES public.members (unc_email) ON DELETE SET NULL ON UPDATE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT unmatched_payments_payer_email_nonempty CHECK (btrim(payer_email) <> ''),
  CONSTRAINT unmatched_payments_plan_type_check CHECK (
    plan_type IS NULL OR plan_type IN ('semester', 'annual')
  ),
  CONSTRAINT unmatched_payments_amount_paid_check CHECK (
    amount_paid IS NULL OR amount_paid >= 0
  )
);

-- Phase 1: Merch & leotard DueFlow Store drops (pricing, sizing, and images live in DueFlow)
CREATE TABLE IF NOT EXISTS public.store_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'merch',
  dueflow_url TEXT NOT NULL,
  dueflow_listing_id TEXT,
  order_deadline DATE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT store_items_title_nonempty CHECK (btrim(title) <> ''),
  CONSTRAINT store_items_category_check CHECK (category IN ('merch', 'leotard')),
  CONSTRAINT store_items_url_nonempty CHECK (btrim(dueflow_url) <> '')
);

-- Phase 2: Competition Team meets and travel/meet fee tracking
CREATE TABLE IF NOT EXISTS public.competitions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  term_id TEXT NOT NULL REFERENCES public.terms (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  name TEXT NOT NULL,
  location TEXT,
  event_date DATE NOT NULL,
  registration_deadline DATE,
  dueflow_url TEXT,
  dueflow_listing_id TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT competitions_name_nonempty CHECK (btrim(name) <> '')
);

CREATE TABLE IF NOT EXISTS public.competition_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  competition_id UUID NOT NULL REFERENCES public.competitions (id) ON DELETE CASCADE,
  unc_email TEXT NOT NULL REFERENCES public.members (unc_email) ON DELETE RESTRICT ON UPDATE CASCADE,
  payment_status TEXT NOT NULL DEFAULT 'unpaid',
  amount_paid NUMERIC(10, 2),
  events TEXT[] NOT NULL DEFAULT '{}',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT competition_members_unique_member UNIQUE (competition_id, unc_email),
  CONSTRAINT competition_members_payment_status_check CHECK (
    payment_status IN ('unpaid', 'paid', 'waived')
  ),
  CONSTRAINT competition_members_amount_paid_check CHECK (
    amount_paid IS NULL OR amount_paid >= 0
  )
);

-- Idempotent migration if Phase 2 tables were created earlier with meet_date / fee_status
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'competitions' AND column_name = 'meet_date'
  ) THEN
    ALTER TABLE public.competitions RENAME COLUMN meet_date TO event_date;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'competition_members' AND column_name = 'fee_status'
  ) THEN
    ALTER TABLE public.competition_members DROP CONSTRAINT IF EXISTS competition_members_fee_status_check;
    ALTER TABLE public.competition_members RENAME COLUMN fee_status TO payment_status;
    UPDATE public.competition_members SET payment_status = 'waived' WHERE payment_status = 'exempt';
    ALTER TABLE public.competition_members
      ADD CONSTRAINT competition_members_payment_status_check CHECK (
        payment_status IN ('unpaid', 'paid', 'waived')
      );
  END IF;
END $$;

-- ============================================================================
-- 2. INDEXES
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_members_payment_emails_gin
  ON public.members USING GIN (payment_emails);

CREATE INDEX IF NOT EXISTS idx_term_memberships_term_id
  ON public.term_memberships (term_id);

CREATE INDEX IF NOT EXISTS idx_dues_plans_term_sort
  ON public.dues_plans (term_id, sort_order, created_at);

CREATE INDEX IF NOT EXISTS idx_store_items_active_sort
  ON public.store_items (is_active, sort_order, created_at);

CREATE INDEX IF NOT EXISTS idx_competitions_term_date
  ON public.competitions (term_id, event_date);

CREATE INDEX IF NOT EXISTS idx_competition_members_email
  ON public.competition_members (unc_email);

CREATE INDEX IF NOT EXISTS idx_import_logs_created_at
  ON public.import_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_member_audit_log_lookup
  ON public.member_audit_log (term_id, unc_email, changed_at DESC);

CREATE INDEX IF NOT EXISTS idx_unmatched_payments_unresolved
  ON public.unmatched_payments (paid_at DESC)
  WHERE resolved_member_email IS NULL;

-- ============================================================================
-- 3. SEED DATA
-- ============================================================================

INSERT INTO public.terms (id, name, academic_year, start_date, is_active)
VALUES ('2027-SPRING', 'Spring 2027', '2026-2027', '2027-01-01', true)
ON CONFLICT (id) DO UPDATE
SET
  academic_year = COALESCE(public.terms.academic_year, EXCLUDED.academic_year),
  start_date = COALESCE(public.terms.start_date, EXCLUDED.start_date);

INSERT INTO public.settings (id, active_term_id, dues_required)
VALUES (1, '2027-SPRING', false)
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- 4. COMPUTED ELIGIBILITY VIEW
-- ============================================================================

-- Runs with caller's permissions (security_invoker = true) so RLS on
-- underlying tables is strictly enforced.
CREATE OR REPLACE VIEW public.current_term_memberships
WITH (security_invoker = true) AS
SELECT
  tm.id,
  m.unc_email,
  m.name,
  m.payment_emails,
  m.created_at AS member_created_at,
  tm.term_id,
  tm.dse_status,
  tm.dues_status,
  tm.plan_type,
  tm.amount_paid,
  tm.last_dse_sync,
  s.dues_required,
  (
    tm.dse_status = 'Approved-Active'
    AND (tm.dues_status = 'paid' OR s.dues_required = false)
  ) AS is_active,
  tm.dues_source,
  tm.groupme_invited,
  tm.teamreach_invited
FROM public.term_memberships AS tm
JOIN public.members AS m
  ON m.unc_email = tm.unc_email
JOIN public.settings AS s
  ON s.id = 1 AND tm.term_id = s.active_term_id;

REVOKE ALL ON public.current_term_memberships FROM anon;
GRANT SELECT ON public.current_term_memberships TO authenticated;

-- Narrowly scoped public check-in RPC (never exposes member lists or notes to anon)
CREATE OR REPLACE FUNCTION public.check_in_status(input_email TEXT)
RETURNS TABLE (
  found BOOLEAN,
  dse_status TEXT,
  dues_status TEXT,
  dues_required BOOLEAN,
  is_active BOOLEAN,
  competitions JSONB
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email TEXT := regexp_replace(
    lower(btrim(COALESCE(input_email, ''))),
    '@(email|ad|live)\.unc\.edu$',
    '@unc.edu'
  );
  v_active_term_id TEXT;
  v_dues_required BOOLEAN := false;
  v_member_exists BOOLEAN := false;
  v_dse_status TEXT;
  v_dues_status TEXT;
  v_is_active BOOLEAN := false;
  v_competitions JSONB := '[]'::jsonb;
BEGIN
  SELECT s.active_term_id, s.dues_required
  INTO v_active_term_id, v_dues_required
  FROM public.settings AS s
  WHERE s.id = 1;

  IF v_email = '' THEN
    RETURN QUERY SELECT false, NULL::TEXT, NULL::TEXT, COALESCE(v_dues_required, false), false, '[]'::jsonb;
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.members AS m WHERE m.unc_email = v_email
  ) INTO v_member_exists;

  IF NOT v_member_exists THEN
    RETURN QUERY SELECT false, NULL::TEXT, NULL::TEXT, COALESCE(v_dues_required, false), false, '[]'::jsonb;
    RETURN;
  END IF;

  SELECT
    tm.dse_status,
    tm.dues_status,
    (
      tm.dse_status = 'Approved-Active'
      AND (tm.dues_status IN ('paid', 'exempt') OR COALESCE(v_dues_required, false) = false)
    )
  INTO v_dse_status, v_dues_status, v_is_active
  FROM public.term_memberships AS tm
  WHERE tm.unc_email = v_email
    AND tm.term_id = v_active_term_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'competition_id', c.id,
        'name', c.name,
        'event_date', c.event_date,
        'payment_status', cm.payment_status,
        'dueflow_url', c.dueflow_url
      )
      ORDER BY c.event_date ASC, c.name ASC
    ),
    '[]'::jsonb
  )
  INTO v_competitions
  FROM public.competition_members AS cm
  JOIN public.competitions AS c
    ON c.id = cm.competition_id
  WHERE cm.unc_email = v_email
    AND c.is_active = true
    AND c.term_id = v_active_term_id;

  RETURN QUERY SELECT
    true,
    COALESCE(v_dse_status, 'not_present'),
    COALESCE(v_dues_status, 'unpaid'),
    COALESCE(v_dues_required, false),
    COALESCE(v_is_active, false),
    v_competitions;
END;
$$;

REVOKE ALL ON FUNCTION public.check_in_status(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_in_status(TEXT) TO anon, authenticated;

-- Trigger function to capture append-only member_audit_log rows
CREATE OR REPLACE FUNCTION public.log_term_membership_audit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_changed_by TEXT := COALESCE(
    NULLIF(auth.jwt() ->> 'email', ''),
    CASE WHEN auth.role() = 'service_role' THEN 'sync-dueflow' ELSE 'system' END
  );
  v_old_json JSONB;
  v_new_json JSONB;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.member_audit_log (
      unc_email, term_id, action, changed_by, old_data, new_data
    )
    VALUES (
      NEW.unc_email, NEW.term_id, 'INSERT', v_changed_by, NULL, to_jsonb(NEW)
    );
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    v_old_json := to_jsonb(OLD);
    v_new_json := to_jsonb(NEW);

    IF (v_old_json - 'last_dse_sync' - 'updated_at')
       IS NOT DISTINCT FROM
       (v_new_json - 'last_dse_sync' - 'updated_at') THEN
      RETURN NEW;
    END IF;

    INSERT INTO public.member_audit_log (
      unc_email, term_id, action, changed_by, old_data, new_data
    )
    VALUES (
      NEW.unc_email, NEW.term_id, 'UPDATE', v_changed_by, v_old_json, v_new_json
    );
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    INSERT INTO public.member_audit_log (
      unc_email, term_id, action, changed_by, old_data, new_data
    )
    VALUES (
      OLD.unc_email, OLD.term_id, 'DELETE', v_changed_by, to_jsonb(OLD), NULL
    );
    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.log_term_membership_audit() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_term_memberships_audit ON public.term_memberships;
CREATE TRIGGER trg_term_memberships_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.term_memberships
  FOR EACH ROW
  EXECUTE FUNCTION public.log_term_membership_audit();

-- ============================================================================
-- 5. ROW LEVEL SECURITY (RLS) & GRANTS
-- ============================================================================

ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dues_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.term_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.import_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.unmatched_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.competitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.competition_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_audit_log ENABLE ROW LEVEL SECURITY;

-- Authenticated officers: full read/write on all tables
DROP POLICY IF EXISTS "Authenticated users full access on members" ON public.members;
CREATE POLICY "Authenticated users full access on members"
  ON public.members
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated users full access on terms" ON public.terms;
CREATE POLICY "Authenticated users full access on terms"
  ON public.terms
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated users full access on dues_plans" ON public.dues_plans;
CREATE POLICY "Authenticated users full access on dues_plans"
  ON public.dues_plans
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated users full access on term_memberships" ON public.term_memberships;
CREATE POLICY "Authenticated users full access on term_memberships"
  ON public.term_memberships
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated users full access on settings" ON public.settings;
CREATE POLICY "Authenticated users full access on settings"
  ON public.settings
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated users full access on import_logs" ON public.import_logs;
CREATE POLICY "Authenticated users full access on import_logs"
  ON public.import_logs
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated users full access on unmatched_payments" ON public.unmatched_payments;
CREATE POLICY "Authenticated users full access on unmatched_payments"
  ON public.unmatched_payments
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated users full access on store_items" ON public.store_items;
CREATE POLICY "Authenticated users full access on store_items"
  ON public.store_items
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated users full access on competitions" ON public.competitions;
CREATE POLICY "Authenticated users full access on competitions"
  ON public.competitions
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated users full access on competition_members" ON public.competition_members;
CREATE POLICY "Authenticated users full access on competition_members"
  ON public.competition_members
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- Audit log is append-only via trigger: authenticated officers may SELECT only
DROP POLICY IF EXISTS "Authenticated users can read member_audit_log" ON public.member_audit_log;
CREATE POLICY "Authenticated users can read member_audit_log"
  ON public.member_audit_log
  FOR SELECT
  TO authenticated
  USING (true);

REVOKE ALL ON public.member_audit_log FROM anon;
REVOKE ALL ON public.member_audit_log FROM authenticated;

-- Public member landing page: anon may only read non-PII settings, terms,
-- active dues_plans, and active store_items
DROP POLICY IF EXISTS "Anon users can read settings" ON public.settings;
CREATE POLICY "Anon users can read settings"
  ON public.settings
  FOR SELECT
  TO anon
  USING (true);

DROP POLICY IF EXISTS "Anon users can read terms" ON public.terms;
CREATE POLICY "Anon users can read terms"
  ON public.terms
  FOR SELECT
  TO anon
  USING (true);

DROP POLICY IF EXISTS "Anon users can read active dues_plans" ON public.dues_plans;
CREATE POLICY "Anon users can read active dues_plans"
  ON public.dues_plans
  FOR SELECT
  TO anon
  USING (is_active = true);

DROP POLICY IF EXISTS "Anon users can read active store_items" ON public.store_items;
CREATE POLICY "Anon users can read active store_items"
  ON public.store_items
  FOR SELECT
  TO anon
  USING (is_active = true);

-- Allow anon and authenticated roles to use the public schema
GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- Public member page needs SELECT only on non-PII tables
GRANT SELECT ON public.settings, public.terms, public.dues_plans, public.store_items TO anon;

-- Officers (authenticated) need full read/write on all tables + the view
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.members,
  public.terms,
  public.dues_plans,
  public.term_memberships,
  public.settings,
  public.import_logs,
  public.unmatched_payments,
  public.store_items,
  public.competitions,
  public.competition_members
TO authenticated;

GRANT SELECT ON public.current_term_memberships TO authenticated;
GRANT SELECT ON public.member_audit_log TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.members,
  public.terms,
  public.dues_plans,
  public.term_memberships,
  public.settings,
  public.import_logs,
  public.unmatched_payments,
  public.store_items,
  public.competitions,
  public.competition_members
TO service_role;

GRANT SELECT, INSERT ON public.member_audit_log TO service_role;
GRANT SELECT ON public.current_term_memberships TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;
