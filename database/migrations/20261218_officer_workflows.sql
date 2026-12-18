BEGIN;

-- ============================================================================
-- 1. TERM_MEMBERSHIPS & SETTINGS COLUMN ADDITIONS
-- ============================================================================

ALTER TABLE public.term_memberships
  ADD COLUMN IF NOT EXISTS dues_source TEXT;

ALTER TABLE public.term_memberships
  DROP CONSTRAINT IF EXISTS term_memberships_dues_source_check;

ALTER TABLE public.term_memberships
  ADD CONSTRAINT term_memberships_dues_source_check CHECK (
    dues_source IS NULL OR dues_source IN ('dueflow', 'full_year', 'exec', 'manual')
  );

ALTER TABLE public.term_memberships
  ADD COLUMN IF NOT EXISTS groupme_invited BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.term_memberships
  ADD COLUMN IF NOT EXISTS teamreach_invited BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS last_dse_import_at TIMESTAMPTZ;

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS last_dueflow_sync_at TIMESTAMPTZ;

-- ============================================================================
-- 2. APPEND-ONLY MEMBER AUDIT LOG & TRIGGER
-- ============================================================================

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

CREATE INDEX IF NOT EXISTS idx_member_audit_log_lookup
  ON public.member_audit_log (term_id, unc_email, changed_at DESC);

ALTER TABLE public.member_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can read member_audit_log" ON public.member_audit_log;
CREATE POLICY "Authenticated users can read member_audit_log"
  ON public.member_audit_log
  FOR SELECT
  TO authenticated
  USING (true);

REVOKE ALL ON public.member_audit_log FROM anon;
REVOKE ALL ON public.member_audit_log FROM authenticated;
GRANT SELECT ON public.member_audit_log TO authenticated;
GRANT SELECT, INSERT ON public.member_audit_log TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.member_audit_log_id_seq TO service_role;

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

    -- Noise guard: ignore routine DSE re-pastes where only timestamps changed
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
-- 3. VIEW & PUBLIC CHECK-IN RPC UPDATES
-- ============================================================================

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
GRANT SELECT ON public.current_term_memberships TO service_role;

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

COMMIT;
