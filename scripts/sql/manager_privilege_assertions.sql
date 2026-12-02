-- Assertions for the manager privilege fix. Included by scripts/verify-manager-privilege.sql.

CREATE OR REPLACE FUNCTION public._mgr_fail(message text)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'ASSERTION FAILED: %', message;
END;
$$;

CREATE OR REPLACE FUNCTION public._mgr_claims(p_sub uuid, p_role text, p_user_meta jsonb, p_app_meta jsonb)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM set_config(
    'request.jwt.claims',
    json_build_object(
      'sub', p_sub,
      'role', p_role,
      'user_metadata', COALESCE(p_user_meta, '{}'::jsonb),
      'app_metadata', COALESCE(p_app_meta, '{}'::jsonb)
    )::text,
    false
  );
END;
$$;

CREATE OR REPLACE FUNCTION public._mgr_ensure_auth_user(
  p_id uuid,
  p_email text,
  p_user_meta jsonb,
  p_app_meta jsonb
)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  col_list text := '';
  val_list text := '';
  rec record;
  instance_sql text := 'NULL';
BEGIN
  IF EXISTS (SELECT 1 FROM auth.users WHERE id = p_id) THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'auth' AND table_name = 'instances'
  ) THEN
    instance_sql := '(SELECT id FROM auth.instances LIMIT 1)';
  END IF;

  FOR rec IN
    SELECT column_name, data_type, udt_name, is_nullable, column_default
    FROM information_schema.columns
    WHERE table_schema = 'auth' AND table_name = 'users'
    ORDER BY ordinal_position
  LOOP
    IF rec.column_name = 'id' THEN
      col_list := col_list || 'id,';
      val_list := val_list || quote_literal(p_id::text) || '::uuid,';
    ELSIF rec.column_name = 'email' THEN
      col_list := col_list || 'email,';
      val_list := val_list || quote_literal(p_email) || ',';
    ELSIF rec.column_name = 'raw_user_meta_data' THEN
      col_list := col_list || 'raw_user_meta_data,';
      val_list := val_list || quote_literal(p_user_meta::text) || '::jsonb,';
    ELSIF rec.column_name = 'raw_app_meta_data' THEN
      col_list := col_list || 'raw_app_meta_data,';
      val_list := val_list || quote_literal(p_app_meta::text) || '::jsonb,';
    ELSIF rec.column_name = 'instance_id' THEN
      col_list := col_list || 'instance_id,';
      val_list := val_list || instance_sql || ',';
    ELSIF rec.column_name IN ('aud', 'role') THEN
      col_list := col_list || quote_ident(rec.column_name) || ',';
      val_list := val_list || quote_literal('authenticated') || ',';
    ELSIF rec.is_nullable = 'NO' AND rec.column_default IS NULL THEN
      col_list := col_list || quote_ident(rec.column_name) || ',';
      IF rec.data_type IN ('text', 'character varying') OR rec.udt_name IN ('varchar', 'text', 'citext') THEN
        val_list := val_list || quote_literal('') || ',';
      ELSIF rec.data_type = 'boolean' THEN
        val_list := val_list || 'false,';
      ELSIF rec.data_type IN ('jsonb', 'json') THEN
        val_list := val_list || '''{}''::jsonb,';
      ELSIF rec.data_type LIKE 'timestamp%' THEN
        val_list := val_list || 'now(),';
      ELSIF rec.data_type = 'uuid' THEN
        val_list := val_list || 'gen_random_uuid(),';
      ELSIF rec.data_type IN ('smallint', 'integer', 'bigint', 'numeric') THEN
        val_list := val_list || '0,';
      ELSE
        RAISE EXCEPTION 'ASSERTION FAILED: cannot default auth.users.% (%)', rec.column_name, rec.data_type;
      END IF;
    END IF;
  END LOOP;

  EXECUTE 'INSERT INTO auth.users (' || left(col_list, length(col_list) - 1) || ') VALUES (' || left(val_list, length(val_list) - 1) || ')';
END;
$$;

CREATE OR REPLACE FUNCTION public._mgr_ensure_quota(p_id uuid, p_name text, p_is_manager boolean)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  col_list text := '';
  val_list text := '';
  rec record;
BEGIN
  IF EXISTS (SELECT 1 FROM public.user_quotas WHERE user_id = p_id) THEN
    RETURN;
  END IF;

  FOR rec IN
    SELECT column_name, data_type, udt_name, is_nullable, column_default
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_quotas'
    ORDER BY ordinal_position
  LOOP
    IF rec.column_name = 'user_id' THEN
      col_list := col_list || 'user_id,';
      val_list := val_list || quote_literal(p_id::text) || '::uuid,';
    ELSIF rec.column_name = 'full_name' THEN
      col_list := col_list || 'full_name,';
      val_list := val_list || quote_literal(p_name) || ',';
    ELSIF rec.column_name = 'monthly_quota' THEN
      col_list := col_list || 'monthly_quota,';
      val_list := val_list || '1000,';
    ELSIF rec.column_name = 'is_manager' THEN
      col_list := col_list || 'is_manager,';
      val_list := val_list || CASE WHEN p_is_manager THEN 'true' ELSE 'false' END || ',';
    ELSIF rec.is_nullable = 'NO' AND rec.column_default IS NULL THEN
      col_list := col_list || quote_ident(rec.column_name) || ',';
      IF rec.data_type IN ('text', 'character varying') OR rec.udt_name IN ('varchar', 'text') THEN
        val_list := val_list || quote_literal('') || ',';
      ELSIF rec.data_type = 'boolean' THEN
        val_list := val_list || 'false,';
      ELSIF rec.data_type IN ('jsonb', 'json') THEN
        val_list := val_list || '''{}''::jsonb,';
      ELSIF rec.data_type LIKE 'timestamp%' THEN
        val_list := val_list || 'now(),';
      ELSIF rec.data_type = 'uuid' THEN
        val_list := val_list || 'gen_random_uuid(),';
      ELSIF rec.data_type IN ('smallint', 'integer', 'bigint', 'numeric') THEN
        val_list := val_list || '0,';
      ELSE
        RAISE EXCEPTION 'ASSERTION FAILED: cannot default user_quotas.% (%)', rec.column_name, rec.data_type;
      END IF;
    END IF;
  END LOOP;

  EXECUTE 'INSERT INTO public.user_quotas (' || left(col_list, length(col_list) - 1) || ') VALUES (' || left(val_list, length(val_list) - 1) || ')';
END;
$$;

DO $$
DECLARE
  def text;
BEGIN
  def := pg_get_functiondef('public.is_manager()'::regprocedure);
  IF def ILIKE '%user_metadata%' OR def ILIKE '%raw_user_meta_data%' THEN
    PERFORM public._mgr_fail('is_manager() still reads user metadata');
  END IF;

  def := pg_get_functiondef('public.is_admin()'::regprocedure);
  IF def ILIKE '%user_metadata%' OR def ILIKE '%raw_user_meta_data%' THEN
    PERFORM public._mgr_fail('is_admin() still reads user metadata');
  END IF;

  def := pg_get_functiondef('public.sync_user_manager_status()'::regprocedure);
  IF def ILIKE '%is_manager_from_jwt_meta(new.raw_user_meta_data)%' THEN
    PERFORM public._mgr_fail('sync trigger still copies is_manager from user metadata');
  END IF;

  def := pg_get_functiondef('public.reassign_account_to_user(bigint, uuid, boolean, boolean, boolean, boolean, boolean)'::regprocedure);
  IF def ILIKE '%user_metadata%' THEN
    PERFORM public._mgr_fail('reassign_account_to_user still reads user_metadata');
  END IF;

  IF to_regprocedure('public.pathfinder_can_access_owner(uuid)') IS NOT NULL THEN
    def := pg_get_functiondef('public.pathfinder_can_access_owner(uuid)'::regprocedure);
    IF def ILIKE '%user_metadata%' THEN
      PERFORM public._mgr_fail('pathfinder_can_access_owner still reads user_metadata');
    END IF;
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.is_manager()', 'EXECUTE') THEN
    PERFORM public._mgr_fail('authenticated cannot execute is_manager()');
  END IF;
  IF NOT has_function_privilege('service_role', 'public.set_user_manager_flag(uuid, boolean)', 'EXECUTE') THEN
    PERFORM public._mgr_fail('service_role cannot execute set_user_manager_flag()');
  END IF;
END $$;

DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('org_settings', 'user_integrations', 'user_quotas')
      AND policyname IN (
        'org_settings_manager_write',
        'user_integrations_select_own_or_manager',
        'user_quotas_manager_flag_no_self_escalation'
      )
  LOOP
    IF COALESCE(pol.qual, '') ILIKE '%user_metadata%'
       OR COALESCE(pol.with_check, '') ILIKE '%user_metadata%' THEN
      PERFORM public._mgr_fail(pol.policyname || ' still reads user_metadata');
    END IF;
  END LOOP;
END $$;

-- Seeded legacy managers (local bootstrap, inserted before the migration).
DO $$
DECLARE
  john_quota boolean;
  jeff_quota boolean;
  ada_quota boolean;
  rep_quota boolean;
  john_app boolean;
  jeff_app boolean;
  ada_admin boolean;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'auth' AND table_name = 'users' AND column_name = 'instance_id'
  ) THEN
    SELECT uq.is_manager INTO john_quota
    FROM public.user_quotas uq
    WHERE uq.user_id = '11111111-1111-4111-8111-111111111111';
    SELECT uq.is_manager INTO jeff_quota
    FROM public.user_quotas uq
    WHERE uq.user_id = '22222222-2222-4222-8222-222222222222';
    SELECT COALESCE(uq.is_manager, false) INTO ada_quota
    FROM public.user_quotas uq
    WHERE uq.user_id = '33333333-3333-4333-8333-333333333333';
    SELECT COALESCE(uq.is_manager, false) INTO rep_quota
    FROM public.user_quotas uq
    WHERE uq.user_id = '44444444-4444-4444-8444-444444444444';

    SELECT public.is_manager_from_jwt_meta(raw_app_meta_data) INTO john_app
    FROM auth.users WHERE id = '11111111-1111-4111-8111-111111111111';
    SELECT public.is_manager_from_jwt_meta(raw_app_meta_data) INTO jeff_app
    FROM auth.users WHERE id = '22222222-2222-4222-8222-222222222222';
    SELECT public.is_admin_from_jwt_meta(raw_app_meta_data) INTO ada_admin
    FROM auth.users WHERE id = '33333333-3333-4333-8333-333333333333';

    IF john_quota IS NOT TRUE OR john_app IS NOT TRUE THEN
      PERFORM public._mgr_fail('John lost manager access during backfill');
    END IF;
    IF jeff_quota IS NOT TRUE OR jeff_app IS NOT TRUE THEN
      PERFORM public._mgr_fail('Jeff lost manager access during backfill');
    END IF;
    IF ada_quota IS TRUE THEN
      PERFORM public._mgr_fail('admin backfill promoted Ada to manager');
    END IF;
    IF ada_admin IS NOT TRUE THEN
      PERFORM public._mgr_fail('Ada admin flag was not copied to app_metadata');
    END IF;
    IF rep_quota IS TRUE THEN
      PERFORM public._mgr_fail('rep was promoted by the backfill');
    END IF;
  END IF;
END $$;

SELECT public._mgr_ensure_auth_user(
  '44444444-4444-4444-8444-444444444444',
  'rep@example.com',
  '{}'::jsonb,
  '{}'::jsonb
);
SELECT public._mgr_ensure_quota('44444444-4444-4444-8444-444444444444', 'Rep', false);

SELECT public._mgr_ensure_auth_user(
  '55555555-5555-4555-8555-555555555555',
  'newbie@example.com',
  '{}'::jsonb,
  '{}'::jsonb
);

SELECT public._mgr_ensure_auth_user(
  '66666666-6666-4666-8666-666666666666',
  'scratch@example.com',
  '{}'::jsonb,
  '{}'::jsonb
);
SELECT public._mgr_ensure_quota('66666666-6666-4666-8666-666666666666', 'Scratch', false);

SELECT public._mgr_ensure_auth_user(
  '11111111-1111-4111-8111-111111111111',
  'john@example.com',
  '{"is_manager": true}'::jsonb,
  '{}'::jsonb
);
SELECT public._mgr_ensure_quota('11111111-1111-4111-8111-111111111111', 'John', true);

-- user_metadata edits must not promote the quota row.
UPDATE auth.users
SET raw_user_meta_data = '{"is_manager": true, "is_admin": true}'::jsonb
WHERE id = '44444444-4444-4444-8444-444444444444';

DO $$
DECLARE
  promoted boolean;
BEGIN
  SELECT COALESCE(is_manager, false) INTO promoted
  FROM public.user_quotas
  WHERE user_id = '44444444-4444-4444-8444-444444444444';
  IF promoted THEN
    PERFORM public._mgr_fail('user_metadata update promoted user_quotas.is_manager');
  END IF;
END $$;

SELECT public._mgr_claims(
  '44444444-4444-4444-8444-444444444444',
  'authenticated',
  '{"is_manager": true, "is_admin": true}'::jsonb,
  '{}'::jsonb
);
SET ROLE authenticated;

DO $$
BEGIN
  IF public.is_manager() THEN
    PERFORM public._mgr_fail('user_metadata.is_manager made is_manager() true');
  END IF;
  IF public.is_admin() THEN
    PERFORM public._mgr_fail('user_metadata.is_admin made is_admin() true');
  END IF;
END $$;

UPDATE public.user_quotas
SET full_name = 'Rep Renamed', is_manager = true
WHERE user_id = '44444444-4444-4444-8444-444444444444';

DO $$
BEGIN
  PERFORM public.set_user_manager_flag('66666666-6666-4666-8666-666666666666', true);
  PERFORM public._mgr_fail('rep self-promoted through set_user_manager_flag');
EXCEPTION
  WHEN OTHERS THEN
    IF SQLERRM LIKE 'ASSERTION FAILED:%' THEN
      RAISE;
    END IF;
    IF SQLERRM NOT LIKE '%Only managers or admins%' THEN
      RAISE EXCEPTION 'ASSERTION FAILED: unexpected RPC error: %', SQLERRM;
    END IF;
END $$;

DO $$
BEGIN
  PERFORM public.reassign_account_to_user(
    1,
    '11111111-1111-4111-8111-111111111111',
    false, false, false, false, false
  );
  PERFORM public._mgr_fail('rep reassigned an account');
EXCEPTION
  WHEN OTHERS THEN
    IF SQLERRM LIKE 'ASSERTION FAILED:%' THEN
      RAISE;
    END IF;
    IF SQLERRM NOT LIKE '%Only managers can reassign accounts%' THEN
      RAISE EXCEPTION 'ASSERTION FAILED: unexpected reassign error: %', SQLERRM;
    END IF;
END $$;

RESET ROLE;
SELECT public._mgr_claims(
  '55555555-5555-4555-8555-555555555555',
  'authenticated',
  '{"is_manager": true}'::jsonb,
  '{}'::jsonb
);
SET ROLE authenticated;

INSERT INTO public.user_quotas (user_id, full_name, monthly_quota, is_manager)
VALUES ('55555555-5555-4555-8555-555555555555', 'Newbie', 42000, true);

RESET ROLE;

DO $$
DECLARE
  rep_name text;
  rep_manager boolean;
  newbie_name text;
  newbie_manager boolean;
BEGIN
  SELECT full_name, COALESCE(is_manager, false)
  INTO rep_name, rep_manager
  FROM public.user_quotas
  WHERE user_id = '44444444-4444-4444-8444-444444444444';

  SELECT full_name, COALESCE(is_manager, false)
  INTO newbie_name, newbie_manager
  FROM public.user_quotas
  WHERE user_id = '55555555-5555-4555-8555-555555555555';

  IF rep_name IS DISTINCT FROM 'Rep Renamed' THEN
    PERFORM public._mgr_fail('first-login style name update did not persist for the rep');
  END IF;
  IF rep_manager THEN
    PERFORM public._mgr_fail('rep self-promoted via user_quotas update');
  END IF;
  IF newbie_name IS DISTINCT FROM 'Newbie' THEN
    PERFORM public._mgr_fail('first-login insert did not persist the name');
  END IF;
  IF newbie_manager THEN
    PERFORM public._mgr_fail('first-login insert stored is_manager = true');
  END IF;
END $$;

-- Existing manager keeps access and can grant the flag. user_metadata is false.
SELECT public._mgr_claims(
  '11111111-1111-4111-8111-111111111111',
  'authenticated',
  '{"is_manager": false}'::jsonb,
  '{}'::jsonb
);
SET ROLE authenticated;

DO $$
BEGIN
  IF NOT public.is_manager() THEN
    PERFORM public._mgr_fail('existing manager lost is_manager()');
  END IF;
  PERFORM public.set_user_manager_flag('66666666-6666-4666-8666-666666666666', true);
END $$;

DO $$
BEGIN
  PERFORM public.reassign_account_to_user(
    1,
    '44444444-4444-4444-8444-444444444444',
    false, false, false, false, false
  );
  PERFORM public._mgr_fail('manager reassign unexpectedly succeeded without an account');
EXCEPTION
  WHEN OTHERS THEN
    IF SQLERRM LIKE '%Only managers can reassign accounts%' THEN
      PERFORM public._mgr_fail('existing manager was rejected by reassign_account_to_user');
    ELSIF SQLERRM LIKE 'ASSERTION FAILED:%' THEN
      RAISE;
    END IF;
END $$;

RESET ROLE;

DO $$
DECLARE
  scratch_manager boolean;
BEGIN
  SELECT COALESCE(is_manager, false) INTO scratch_manager
  FROM public.user_quotas
  WHERE user_id = '66666666-6666-4666-8666-666666666666';
  IF scratch_manager IS NOT TRUE THEN
    PERFORM public._mgr_fail('manager RPC did not set is_manager');
  END IF;
END $$;

-- Server app_metadata still promotes. A later user_metadata write must not.
UPDATE auth.users
SET raw_app_meta_data = '{"is_manager": true}'::jsonb
WHERE id = '55555555-5555-4555-8555-555555555555';

DO $$
DECLARE
  promoted boolean;
BEGIN
  SELECT COALESCE(is_manager, false) INTO promoted
  FROM public.user_quotas
  WHERE user_id = '55555555-5555-4555-8555-555555555555';
  IF promoted IS NOT TRUE THEN
    PERFORM public._mgr_fail('app_metadata.is_manager did not sync into user_quotas');
  END IF;
END $$;

SELECT public._mgr_claims(
  '33333333-3333-4333-8333-333333333333',
  'authenticated',
  '{"is_admin": false}'::jsonb,
  '{}'::jsonb
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = '33333333-3333-4333-8333-333333333333') THEN
    RETURN;
  END IF;
  IF NOT public.is_admin_from_jwt_meta((SELECT raw_app_meta_data FROM auth.users WHERE id = '33333333-3333-4333-8333-333333333333')) THEN
    RETURN;
  END IF;
  PERFORM public._mgr_claims(
    '33333333-3333-4333-8333-333333333333',
    'authenticated',
    '{"is_admin": false}'::jsonb,
    '{}'::jsonb
  );
  IF NOT public.is_admin() THEN
    PERFORM public._mgr_fail('app_metadata admin lost is_admin()');
  END IF;
END $$;

RESET ROLE;
SELECT public._mgr_claims(
  '00000000-0000-4000-8000-000000000000',
  'service_role',
  '{}'::jsonb,
  '{}'::jsonb
);
SET ROLE service_role;

UPDATE public.user_quotas
SET is_manager = false
WHERE user_id = '66666666-6666-4666-8666-666666666666';

UPDATE public.user_quotas
SET is_manager = true
WHERE user_id = '44444444-4444-4444-8444-444444444444';

RESET ROLE;

DO $$
DECLARE
  rep_manager boolean;
  scratch_manager boolean;
BEGIN
  SELECT COALESCE(is_manager, false) INTO rep_manager
  FROM public.user_quotas
  WHERE user_id = '44444444-4444-4444-8444-444444444444';
  SELECT COALESCE(is_manager, false) INTO scratch_manager
  FROM public.user_quotas
  WHERE user_id = '66666666-6666-4666-8666-666666666666';
  IF rep_manager IS NOT TRUE THEN
    PERFORM public._mgr_fail('service_role could not grant is_manager');
  END IF;
  IF scratch_manager IS TRUE THEN
    PERFORM public._mgr_fail('service_role could not clear is_manager');
  END IF;
END $$;

-- Put the rep back so a second local run still starts from a non-manager.
UPDATE public.user_quotas
SET is_manager = false
WHERE user_id = '44444444-4444-4444-8444-444444444444';
