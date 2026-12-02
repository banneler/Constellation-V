-- Local-only schema stub. Do not run this against a hosted Supabase project.
-- scripts/verify-manager-privilege.sql skips it when auth.users.instance_id exists.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
  END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS auth.users (
  id uuid PRIMARY KEY,
  email text,
  raw_app_meta_data jsonb,
  raw_user_meta_data jsonb
);

CREATE OR REPLACE FUNCTION auth.jwt()
RETURNS jsonb
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
$$;

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(auth.jwt() ->> 'sub', '')::uuid;
$$;

CREATE OR REPLACE FUNCTION auth.role()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(NULLIF(auth.jwt() ->> 'role', ''), NULLIF(current_setting('role', true), ''));
$$;

GRANT EXECUTE ON FUNCTION auth.jwt() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.role() TO anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.user_quotas (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id),
  full_name text,
  monthly_quota numeric,
  is_manager boolean,
  show_in_pipeline boolean DEFAULT true,
  exclude_from_reporting boolean DEFAULT false,
  deactivated_at timestamptz,
  deactivated_by uuid,
  deactivation_reason text
);

CREATE TABLE IF NOT EXISTS public.org_settings (
  id integer PRIMARY KEY,
  email_calendar_enabled boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.user_integrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid
);

INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data)
VALUES
  ('11111111-1111-4111-8111-111111111111', 'john@example.com', '{"is_manager": true, "full_name": "John"}'::jsonb, '{}'::jsonb),
  ('22222222-2222-4222-8222-222222222222', 'jeff@example.com', '{"is_manager": "yes", "full_name": "Jeff"}'::jsonb, '{}'::jsonb),
  ('33333333-3333-4333-8333-333333333333', 'ada@example.com', '{"is_admin": true, "full_name": "Ada"}'::jsonb, '{}'::jsonb),
  ('44444444-4444-4444-8444-444444444444', 'rep@example.com', '{}'::jsonb, '{}'::jsonb)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.user_quotas (user_id, full_name, monthly_quota, is_manager)
VALUES
  ('11111111-1111-4111-8111-111111111111', 'John', 100000, false),
  ('22222222-2222-4222-8222-222222222222', 'Jeff', 100000, false),
  ('33333333-3333-4333-8333-333333333333', 'Ada', 80000, false),
  ('44444444-4444-4444-8444-444444444444', 'Rep', 50000, false)
ON CONFLICT (user_id) DO NOTHING;
