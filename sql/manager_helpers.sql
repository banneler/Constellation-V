-- Manager predicate shared by RLS and reassign_account_to_user.
-- Authorization sources: public.user_quotas.is_manager and app_metadata.
-- user_metadata is user-editable and must not be consulted.
--
-- Applying the privilege fix on a database requires the migration
-- supabase/migrations/20261202180000_lock_manager_authorization.sql
-- (quota guard, auth sync trigger, and one-time backfill). Re-running this
-- file only refreshes the helper functions and must not reintroduce
-- user_metadata.

CREATE OR REPLACE FUNCTION public.jwt_meta_flag(meta jsonb, flag_key text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN meta IS NULL OR jsonb_typeof(meta) <> 'object' OR flag_key IS NULL THEN false
    ELSE CASE COALESCE(jsonb_typeof(meta -> flag_key), 'null')
      WHEN 'boolean' THEN (meta -> flag_key) = 'true'::jsonb
      WHEN 'string' THEN lower(trim(meta ->> flag_key)) IN ('true', 't', '1', 'yes')
      WHEN 'number' THEN (meta ->> flag_key)::numeric <> 0
      ELSE false
    END
  END;
$$;

REVOKE ALL ON FUNCTION public.jwt_meta_flag(jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.jwt_meta_flag(jsonb, text) TO authenticated, anon, service_role;

CREATE OR REPLACE FUNCTION public.is_manager_from_jwt_meta(meta jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT public.jwt_meta_flag(meta, 'is_manager');
$$;

REVOKE ALL ON FUNCTION public.is_manager_from_jwt_meta(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_manager_from_jwt_meta(jsonb) TO authenticated, anon, service_role;

CREATE OR REPLACE FUNCTION public.is_manager()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
      (
        SELECT uq.is_manager
        FROM public.user_quotas uq
        WHERE uq.user_id = (SELECT auth.uid())
      ),
      false
    )
    OR public.is_manager_from_jwt_meta((SELECT auth.jwt()) -> 'app_metadata');
$$;

REVOKE ALL ON FUNCTION public.is_manager() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_manager() TO authenticated, anon, service_role;
