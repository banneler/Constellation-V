-- Manager authorization checks.
--
-- Local disposable Postgres (no auth.users.instance_id):
--   bootstraps a stub, applies the lock-manager migration, then asserts.
--
-- Throwaway / non-production Supabase (auth.users.instance_id exists):
--   does not replace auth helpers or re-apply the migration. Apply
--   supabase/migrations/20261202180000_lock_manager_authorization.sql first.
--   Assertions run inside a transaction and roll back.
--
-- Do not point this script at a live production database.

\set ON_ERROR_STOP on

SELECT CASE
  WHEN EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'auth'
      AND table_name = 'users'
      AND column_name = 'instance_id'
  ) THEN 1
  ELSE 0
END AS hosted_auth
\gset

\if :hosted_auth
  \echo 'Hosted auth detected. Assertions will roll back.'
  \echo 'Apply 20261202180000_lock_manager_authorization.sql before this script.'
\else
  \echo 'Local auth stub. Bootstrapping and applying the manager migration.'
  \ir sql/manager_privilege_bootstrap.sql
  \ir ../supabase/migrations/20261202180000_lock_manager_authorization.sql
\endif

\if :hosted_auth
BEGIN;
\endif

\ir sql/manager_privilege_assertions.sql

\if :hosted_auth
ROLLBACK;
\echo 'Rolled back throwaway manager assertions.'
\else
\echo 'Local manager privilege checks passed.'
\endif
