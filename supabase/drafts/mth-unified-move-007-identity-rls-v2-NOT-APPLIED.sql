-- =============================================================================
-- mth-unified-move-007-identity-rls-v2-NOT-APPLIED.sql
-- Corrected Unified Move Candidate 7 Identity & RLS Migration (v2)
-- Supersedes v1 draft: 766bca1ed1f204a3020ab89347311d09a02a990a754349528a5833bdf985b8e0
-- Author: TrustHub Supabase Security (SUPASEC), coordinated with B4 & C9
-- Date: 2026-12-22
-- STATUS: NOT APPLIED — Requires explicit Founder GO before branch or prod execution.
-- R-AUTH=HOLD | R-AGGREGATE=HOLD | PRODUCTION_ACTIVITY=NONE
-- =============================================================================
--
-- Security Correction vs. v1 (766bca1e...):
--   * Relocates mth_session_is_active() out of PostgREST-exposed schema public
--     into private, non-exposed schema mth_internal.
--   * Eliminates the +1 authenticated_security_definer_function_executable
--     Security Advisor WARN that v1 would introduce, preserving the agreed
--     0 ERROR / max 6 accepted WARN production acceptance standard.
--   * Uses initplan-friendly (select auth.uid()) and
--     (select mth_internal.mth_session_is_active()) in saved_* RLS policies.
--   * Zero Move application runtime code changes required (confirmed zero .rpc()
--     callers of mth_session_is_active in B4-MTH-CANDIDATE-7-MOVE at c3e7f82f).
--
-- Invariants preserved verbatim from v1:
--   * Does not count rows and does not create unique indexes on saved_* (R-AGGREGATE=HOLD).
--   * Target is Move specialist database only (not Ask parent).
--   * ON DELETE RESTRICT FK from consumer_identity_links(move_user_id) -> auth.users(id).
--   * FORCE ROW LEVEL SECURITY + REVOKE ALL FROM PUBLIC, anon, authenticated on all
--     3 identity tables and public.network_auth_handoffs.
--   * Unlink sets revoked_at and does not delete saved_* rows; native marker-free
--     Move sessions remain allowed without a link row.
--   * Rollback script: ROLLBACK-mth-unified-move-007-identity-rls-v2.sql
-- =============================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- -----------------------------------------------------------------------------
-- 1. Private Non-Exposed Schema for RLS Security-Definer Helpers
-- -----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS mth_internal;
REVOKE ALL ON SCHEMA mth_internal FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA mth_internal TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Candidate 7 Identity & Lease Tables (fail-closed, service_role only)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.consumer_identity_links (
  ask_sub text NOT NULL,
  move_user_id uuid NOT NULL,
  method text NOT NULL,
  linked_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revoked_before_at timestamptz,
  session_generation bigint NOT NULL DEFAULT 0,
  CONSTRAINT consumer_identity_links_pkey PRIMARY KEY (ask_sub),
  CONSTRAINT consumer_identity_links_move_user_key UNIQUE (move_user_id),
  CONSTRAINT consumer_identity_links_move_user_id_fkey
    FOREIGN KEY (move_user_id) REFERENCES auth.users (id) ON DELETE RESTRICT,
  CONSTRAINT consumer_identity_links_method_check CHECK (
    method IN ('verified_ownership', 'new_specialist_account')
  ),
  CONSTRAINT consumer_identity_links_ask_sub_check CHECK (
    char_length(ask_sub) BETWEEN 1 AND 200
    AND position('@' IN ask_sub) = 0
    AND position(' ' IN ask_sub) = 0
  ),
  CONSTRAINT consumer_identity_links_unlink_check CHECK (
    revoked_at IS NULL OR revoked_at >= linked_at
  ),
  CONSTRAINT consumer_identity_links_generation_check CHECK (session_generation >= 0)
);

CREATE TABLE IF NOT EXISTS public.consumed_assertions (
  jti text NOT NULL,
  ask_sub text NOT NULL,
  audience text NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT consumed_assertions_pkey PRIMARY KEY (jti),
  CONSTRAINT consumed_assertions_jti_check CHECK (
    char_length(jti) BETWEEN 1 AND 200
    AND position('@' IN jti) = 0
  ),
  CONSTRAINT consumed_assertions_audience_check CHECK (
    char_length(audience) BETWEEN 1 AND 200
    AND position(' ' IN audience) = 0
  ),
  CONSTRAINT consumed_assertions_ask_sub_check CHECK (
    char_length(ask_sub) BETWEEN 1 AND 200
    AND position('@' IN ask_sub) = 0
  )
);

CREATE TABLE IF NOT EXISTS public.mth_provision_leases (
  ask_sub text PRIMARY KEY,
  lease_token uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  CONSTRAINT mth_provision_leases_ask_sub_check CHECK (
    char_length(ask_sub) BETWEEN 1 AND 200
    AND position('@' IN ask_sub) = 0
    AND position(' ' IN ask_sub) = 0
  )
);

ALTER TABLE public.consumer_identity_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consumer_identity_links FORCE ROW LEVEL SECURITY;
ALTER TABLE public.consumed_assertions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consumed_assertions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.mth_provision_leases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mth_provision_leases FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.consumer_identity_links FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.consumed_assertions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.mth_provision_leases FROM PUBLIC, anon, authenticated;

CREATE INDEX IF NOT EXISTS consumed_assertions_expires_at_idx
  ON public.consumed_assertions (expires_at);

ALTER TABLE public.consumed_assertions
  DROP CONSTRAINT IF EXISTS consumed_assertions_link_fkey;
ALTER TABLE public.consumed_assertions
  ADD CONSTRAINT consumed_assertions_link_fkey
  FOREIGN KEY (ask_sub) REFERENCES public.consumer_identity_links (ask_sub);

-- -----------------------------------------------------------------------------
-- 3. Service-Role Helper Functions (remain in public for admin.rpc(); zero
--    anon/authenticated EXECUTE so zero Advisor warnings)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mth_purge_consumed_assertions(p_now timestamptz)
RETURNS bigint
LANGUAGE sql
SET search_path = pg_catalog
AS $$
  WITH removed AS (
    DELETE FROM public.consumed_assertions
    WHERE expires_at < p_now
    RETURNING 1
  )
  SELECT count(*)::bigint FROM removed;
$$;

REVOKE ALL ON FUNCTION public.mth_purge_consumed_assertions(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mth_purge_consumed_assertions(timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.mth_find_provisioned_user_by_ask_sub(p_ask_sub text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, auth
AS $$
  SELECT u.id
  FROM auth.users u
  WHERE u.deleted_at IS NULL
    AND u.raw_app_meta_data ->> 'mth_provision_ask_sub' = p_ask_sub
  ORDER BY u.created_at ASC
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.mth_find_provisioned_user_by_ask_sub(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mth_find_provisioned_user_by_ask_sub(text) TO service_role;

CREATE OR REPLACE FUNCTION public.mth_acquire_provision_lease(
  p_ask_sub text,
  p_lease_token uuid,
  p_ttl_seconds integer
) RETURNS boolean
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  v_now timestamptz := pg_catalog.now();
BEGIN
  IF p_ttl_seconds IS NULL OR p_ttl_seconds < 1 OR p_ttl_seconds > 30 THEN
    RAISE EXCEPTION 'lease_ttl_rejected';
  END IF;
  INSERT INTO public.mth_provision_leases AS lease (ask_sub, lease_token, expires_at)
  VALUES (p_ask_sub, p_lease_token, v_now + make_interval(secs => p_ttl_seconds))
  ON CONFLICT (ask_sub) DO UPDATE
    SET lease_token = excluded.lease_token,
        expires_at = excluded.expires_at
    WHERE lease.expires_at <= v_now;
  RETURN EXISTS (
    SELECT 1
    FROM public.mth_provision_leases held
    WHERE held.ask_sub = p_ask_sub
      AND held.lease_token = p_lease_token
  );
END;
$$;

REVOKE ALL ON FUNCTION public.mth_acquire_provision_lease(text, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mth_acquire_provision_lease(text, uuid, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.mth_link_new_specialist_account(
  p_ask_sub text,
  p_move_user_id uuid,
  p_now timestamptz
) RETURNS uuid
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  v_canonical uuid;
BEGIN
  IF p_move_user_id IS NULL THEN
    RAISE EXCEPTION 'move_user_missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM auth.users u
    WHERE u.id = p_move_user_id AND u.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'move_user_not_found';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.consumer_identity_links existing
    WHERE existing.ask_sub = p_ask_sub AND existing.revoked_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'LINK_REVOKED';
  END IF;
  INSERT INTO public.consumer_identity_links (
    ask_sub, move_user_id, method, linked_at, session_generation
  ) VALUES (
    p_ask_sub, p_move_user_id, 'new_specialist_account', p_now, 0
  )
  ON CONFLICT (ask_sub) DO NOTHING;
  SELECT existing.move_user_id INTO v_canonical
  FROM public.consumer_identity_links existing
  WHERE existing.ask_sub = p_ask_sub;
  RETURN v_canonical;
END;
$$;

REVOKE ALL ON FUNCTION public.mth_link_new_specialist_account(text, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mth_link_new_specialist_account(text, uuid, timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.mth_revoke_move_sessions(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = auth, pg_catalog
AS $$
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'user_required';
  END IF;
  UPDATE auth.refresh_tokens
  SET revoked = true
  WHERE user_id::text = p_user_id::text;
  DELETE FROM auth.sessions
  WHERE user_id::text = p_user_id::text;
END;
$$;

REVOKE ALL ON FUNCTION public.mth_revoke_move_sessions(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mth_revoke_move_sessions(uuid) TO service_role;

-- -----------------------------------------------------------------------------
-- 4. Private RLS Session-Active Helper (relocated to non-exposed mth_internal)
--    Defensive drop of any prior public.mth_session_is_active() after policies
--    are replaced below.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION mth_internal.mth_session_is_active()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_app jsonb;
  v_gen_text text;
  v_fed boolean;
  v_gen bigint;
  v_iat bigint;
BEGIN
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;

  v_app := coalesce(auth.jwt() -> 'app_metadata', '{}'::jsonb);
  v_fed := coalesce((v_app ->> 'mth_federated')::boolean, false);
  v_gen_text := v_app ->> 'session_generation';

  -- A provision stamp is not a native session.
  -- A marker-free native Move session stays allowed without a link row.
  IF NOT v_fed
     AND v_gen_text IS NULL
     AND (
       v_app -> 'mth_provision_ask_sub' IS NULL
       OR v_app -> 'mth_provision_ask_sub' = 'null'::jsonb
     )
  THEN
    RETURN true;
  END IF;

  IF v_gen_text IS NULL OR v_gen_text !~ '^[0-9]+$' THEN
    RETURN false;
  END IF;
  v_gen := v_gen_text::bigint;
  v_iat := coalesce((auth.jwt() ->> 'iat')::bigint, 0);

  RETURN EXISTS (
    SELECT 1
    FROM public.consumer_identity_links l
    WHERE l.move_user_id = v_uid
      AND l.revoked_at IS NULL
      AND l.session_generation = v_gen
      AND (l.revoked_before_at IS NULL OR v_iat >= floor(extract(epoch FROM l.revoked_before_at))::bigint)
  );
END;
$$;

REVOKE ALL ON FUNCTION mth_internal.mth_session_is_active() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION mth_internal.mth_session_is_active() TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. Replace saved_* Policies & Tighten Grants (no anon, no TRUNCATE)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT pol.polname, cls.relname
    FROM pg_policy pol
    JOIN pg_class cls ON cls.oid = pol.polrelid
    JOIN pg_namespace nsp ON nsp.oid = cls.relnamespace
    WHERE nsp.nspname = 'public'
      AND cls.relname IN ('saved_move_plans', 'saved_inventories', 'saved_movers', 'saved_comparisons')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.polname, r.relname);
  END LOOP;
END
$$;

DROP FUNCTION IF EXISTS public.mth_session_is_active();

REVOKE ALL ON TABLE public.saved_move_plans FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.saved_inventories FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.saved_movers FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.saved_comparisons FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.saved_move_plans TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.saved_inventories TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.saved_movers TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.saved_comparisons TO authenticated;

CREATE POLICY saved_move_plans_owner_active ON public.saved_move_plans
  FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id AND (SELECT mth_internal.mth_session_is_active()))
  WITH CHECK ((SELECT auth.uid()) = user_id AND (SELECT mth_internal.mth_session_is_active()));

CREATE POLICY saved_inventories_owner_active ON public.saved_inventories
  FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id AND (SELECT mth_internal.mth_session_is_active()))
  WITH CHECK ((SELECT auth.uid()) = user_id AND (SELECT mth_internal.mth_session_is_active()));

CREATE POLICY saved_movers_owner_active ON public.saved_movers
  FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id AND (SELECT mth_internal.mth_session_is_active()))
  WITH CHECK ((SELECT auth.uid()) = user_id AND (SELECT mth_internal.mth_session_is_active()));

CREATE POLICY saved_comparisons_owner_active ON public.saved_comparisons
  FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id AND (SELECT mth_internal.mth_session_is_active()))
  WITH CHECK ((SELECT auth.uid()) = user_id AND (SELECT mth_internal.mth_session_is_active()));

ALTER TABLE public.network_auth_handoffs FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.network_auth_handoffs FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 6. Transactional Post-Check Assertions
-- -----------------------------------------------------------------------------
DO $verify$
BEGIN
  IF to_regprocedure('public.mth_session_is_active()') IS NOT NULL THEN
    RAISE EXCEPTION 'post-check failed: public.mth_session_is_active() must not exist';
  END IF;
  IF to_regprocedure('mth_internal.mth_session_is_active()') IS NULL THEN
    RAISE EXCEPTION 'post-check failed: mth_internal.mth_session_is_active() missing';
  END IF;
  IF has_function_privilege('anon', 'mth_internal.mth_session_is_active()', 'EXECUTE') THEN
    RAISE EXCEPTION 'post-check failed: anon must not have EXECUTE on mth_internal.mth_session_is_active()';
  END IF;
  IF NOT has_function_privilege('authenticated', 'mth_internal.mth_session_is_active()', 'EXECUTE') THEN
    RAISE EXCEPTION 'post-check failed: authenticated must have EXECUTE on mth_internal.mth_session_is_active()';
  END IF;
END
$verify$;

COMMIT;
