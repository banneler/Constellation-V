-- Stop treating user-editable user_metadata as a manager or admin grant.
--
-- Supabase lets a signed-in user change raw_user_meta_data with
-- auth.updateUser({ data }). Manager RLS, reassignment, and the auth sync
-- trigger previously treated that blob as authoritative, so a rep could
-- self-promote and pass FOR ALL manager policies.
--
-- Server-controlled sources after this migration:
--   public.user_quotas.is_manager
--   auth.users.raw_app_meta_data is_manager / is_admin
--
-- Existing managers are preserved: flags already stored in user_metadata or
-- app_metadata are copied once into user_quotas and raw_app_meta_data.
-- user_metadata is left in place so a client that has not refreshed yet still
-- sees the old claim, but new writes to it no longer grant access.

create or replace function public.jwt_meta_flag(meta jsonb, flag_key text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select case
    when meta is null or jsonb_typeof(meta) <> 'object' or flag_key is null then false
    else case coalesce(jsonb_typeof(meta -> flag_key), 'null')
      when 'boolean' then (meta -> flag_key) = 'true'::jsonb
      when 'string' then lower(trim(meta ->> flag_key)) in ('true', 't', '1', 'yes')
      when 'number' then (meta ->> flag_key)::numeric <> 0
      else false
    end
  end;
$$;

revoke all on function public.jwt_meta_flag(jsonb, text) from public;
grant execute on function public.jwt_meta_flag(jsonb, text) to authenticated, anon, service_role;

create or replace function public.is_manager_from_jwt_meta(meta jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select public.jwt_meta_flag(meta, 'is_manager');
$$;

revoke all on function public.is_manager_from_jwt_meta(jsonb) from public;
grant execute on function public.is_manager_from_jwt_meta(jsonb) to authenticated, anon, service_role;

create or replace function public.is_admin_from_jwt_meta(meta jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select public.jwt_meta_flag(meta, 'is_admin');
$$;

revoke all on function public.is_admin_from_jwt_meta(jsonb) from public;
grant execute on function public.is_admin_from_jwt_meta(jsonb) to authenticated, anon, service_role;

-- Hot path used by manager RLS. Quota row is live; app_metadata is the
-- server-signed JWT claim. user_metadata is intentionally not read.
create or replace function public.is_manager()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
      (
        select uq.is_manager
        from public.user_quotas uq
        where uq.user_id = (select auth.uid())
      ),
      false
    )
    or public.is_manager_from_jwt_meta((select auth.jwt()) -> 'app_metadata');
$$;

revoke all on function public.is_manager() from public;
grant execute on function public.is_manager() to authenticated, anon, service_role;

comment on function public.is_manager() is
  'True when user_quotas.is_manager or app_metadata.is_manager is set. Ignores user_metadata.';

-- Live app_metadata, not the JWT, so an admin promoted in this migration is
-- recognized before their access token refreshes.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select public.is_admin_from_jwt_meta(
    (
      select au.raw_app_meta_data
      from auth.users au
      where au.id = (select auth.uid())
    )
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated, anon, service_role;

comment on function public.is_admin() is
  'True when raw_app_meta_data.is_admin is set for auth.uid(). Ignores user_metadata.';

create or replace function public.caller_is_manager_or_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select coalesce(
      (
        select uq.is_manager
        from public.user_quotas uq
        where uq.user_id = (select auth.uid())
          and uq.deactivated_at is null
      ),
      false
    )
    or public.is_manager_from_jwt_meta(
      (
        select au.raw_app_meta_data
        from auth.users au
        where au.id = (select auth.uid())
      )
    )
    or public.is_admin();
$$;

revoke all on function public.caller_is_manager_or_admin() from public;
grant execute on function public.caller_is_manager_or_admin() to authenticated, anon, service_role;

-- Auth metadata sync. is_manager follows app_metadata only. A profile update
-- that touches user_metadata must not promote or demote the quota flag.
-- exclude_from_reporting is unchanged: update-user-admin still writes it to
-- auth metadata and Admin reads it from user_quotas.
create or replace function public.sync_user_manager_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.user_quotas uq
  set
    is_manager = case
      when new.raw_app_meta_data ? 'is_manager'
        then public.is_manager_from_jwt_meta(new.raw_app_meta_data)
      else uq.is_manager
    end,
    exclude_from_reporting = case
      when (new.raw_app_meta_data ? 'exclude_from_reporting')
        or (new.raw_user_meta_data ? 'exclude_from_reporting')
        then lower(trim(coalesce(
          new.raw_app_meta_data ->> 'exclude_from_reporting',
          new.raw_user_meta_data ->> 'exclude_from_reporting',
          'false'
        ))) in ('true', 't', '1', 'yes')
      else uq.exclude_from_reporting
    end
  where uq.user_id = new.id;

  return new;
end;
$$;

revoke all on function public.sync_user_manager_status() from public;
grant execute on function public.sync_user_manager_status() to service_role;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant execute on function public.sync_user_manager_status() to supabase_auth_admin;
  end if;
end $$;

do $$
begin
  if to_regclass('auth.users') is null then
    raise exception 'auth.users is required before locking manager authorization';
  end if;

  if not exists (
    select 1
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    join pg_proc p on p.oid = t.tgfoid
    where n.nspname = 'auth'
      and c.relname = 'users'
      and p.proname = 'sync_user_manager_status'
      and not t.tgisinternal
  ) then
    create trigger sync_user_manager_status
    after update of raw_app_meta_data, raw_user_meta_data on auth.users
    for each row
    execute function public.sync_user_manager_status();
  end if;
end $$;

-- === one-time backfill from legacy metadata (not an authorization check) ===
-- Copy a truthy manager flag into the quota row before user_metadata is ignored.
update public.user_quotas uq
set is_manager = true
from auth.users au
where uq.user_id = au.id
  and coalesce(uq.is_manager, false) = false
  and (
    public.is_manager_from_jwt_meta(au.raw_app_meta_data)
    or public.is_manager_from_jwt_meta(au.raw_user_meta_data)
  );

-- Copy manager/admin flags into app_metadata so the server-signed claim matches.
-- Does not remove user_metadata keys (harmless once ignored; keeps current
-- sessions working until the new client is loaded).
update auth.users au
set raw_app_meta_data = case
  when public.is_admin_from_jwt_meta(au.raw_user_meta_data)
       and not public.is_admin_from_jwt_meta(au.raw_app_meta_data)
    then jsonb_set(
      case
        when public.is_manager_from_jwt_meta(au.raw_user_meta_data)
             and not public.is_manager_from_jwt_meta(au.raw_app_meta_data)
          then jsonb_set(coalesce(au.raw_app_meta_data, '{}'::jsonb), '{is_manager}', 'true'::jsonb, true)
        else coalesce(au.raw_app_meta_data, '{}'::jsonb)
      end,
      '{is_admin}',
      'true'::jsonb,
      true
    )
  when public.is_manager_from_jwt_meta(au.raw_user_meta_data)
       and not public.is_manager_from_jwt_meta(au.raw_app_meta_data)
    then jsonb_set(coalesce(au.raw_app_meta_data, '{}'::jsonb), '{is_manager}', 'true'::jsonb, true)
  else au.raw_app_meta_data
end
where (
    public.is_manager_from_jwt_meta(au.raw_user_meta_data)
    and not public.is_manager_from_jwt_meta(au.raw_app_meta_data)
  )
  or (
    public.is_admin_from_jwt_meta(au.raw_user_meta_data)
    and not public.is_admin_from_jwt_meta(au.raw_app_meta_data)
  );

-- Reject self-promotion even when a permissive policy allows the upsert.
-- Non-managers keep name/quota writes; the flag is forced back.
-- service_role, postgres, and existing managers/admins may set the flag.
create or replace function public.enforce_user_quotas_manager_flag()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  allowed boolean;
begin
  if coalesce((select auth.jwt()) ->> 'role', '') = 'service_role'
     or current_user in ('service_role', 'postgres', 'supabase_admin', 'supabase_auth_admin')
  then
    return new;
  end if;

  allowed := public.caller_is_manager_or_admin();

  if tg_op = 'INSERT' then
    if coalesce(new.is_manager, false) and not allowed then
      new.is_manager := false;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE'
     and new.is_manager is distinct from old.is_manager
     and not allowed
  then
    new.is_manager := old.is_manager;
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_user_quotas_manager_flag() from public;
grant execute on function public.enforce_user_quotas_manager_flag() to authenticated, anon, service_role;

create or replace function public.user_quota_manager_assignment_allowed(p_user_id uuid, p_new_is_manager boolean)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  existing boolean;
begin
  if public.caller_is_manager_or_admin() then
    return true;
  end if;

  select uq.is_manager
  into existing
  from public.user_quotas uq
  where uq.user_id = p_user_id;

  if not found then
    return coalesce(p_new_is_manager, false) = false;
  end if;

  return p_new_is_manager is not distinct from existing;
end;
$$;

revoke all on function public.user_quota_manager_assignment_allowed(uuid, boolean) from public;
grant execute on function public.user_quota_manager_assignment_allowed(uuid, boolean) to authenticated, anon, service_role;

drop trigger if exists user_quotas_enforce_manager_flag on public.user_quotas;
create trigger user_quotas_enforce_manager_flag
before insert or update on public.user_quotas
for each row
execute function public.enforce_user_quotas_manager_flag();

alter table public.user_quotas enable row level security;

-- Fresh projects have no user_quotas policies in this repo (they lived only in
-- the hosted database). Add own-row access when none exist so first-login
-- name/quota upserts still work. Existing permissive policies are left alone;
-- the restrictive policy below ANDs with them.
do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'user_quotas'
      and permissive = 'PERMISSIVE'
  ) then
    grant select, insert, update on table public.user_quotas to authenticated;
    grant all on table public.user_quotas to service_role;

    create policy user_quotas_select_own_or_manager
      on public.user_quotas
      for select
      to authenticated
      using (
        user_id = (select auth.uid())
        or (select public.is_manager())
        or (select public.is_admin())
      );

    create policy user_quotas_insert_own_or_manager
      on public.user_quotas
      for insert
      to authenticated
      with check (
        user_id = (select auth.uid())
        or (select public.is_manager())
        or (select public.is_admin())
      );

    create policy user_quotas_update_own_or_manager
      on public.user_quotas
      for update
      to authenticated
      using (
        user_id = (select auth.uid())
        or (select public.is_manager())
        or (select public.is_admin())
      )
      with check (
        user_id = (select auth.uid())
        or (select public.is_manager())
        or (select public.is_admin())
      );
  end if;
end $$;

drop policy if exists user_quotas_manager_flag_no_self_escalation on public.user_quotas;
create policy user_quotas_manager_flag_no_self_escalation
  on public.user_quotas
  as restrictive
  for all
  to authenticated
  using (true)
  with check (
    (select public.user_quota_manager_assignment_allowed(user_id, is_manager))
  );

-- Managers and admins set the flag here. update-user-admin is not in this
-- repo and historically wrote auth metadata; this RPC keeps the checkbox
-- authoritative in user_quotas and app_metadata.
create or replace function public.set_user_manager_flag(p_user_id uuid, p_is_manager boolean)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;
  if p_user_id is null then
    raise exception 'Target user is required';
  end if;
  if not public.caller_is_manager_or_admin() then
    raise exception 'Only managers or admins can change manager status';
  end if;

  update public.user_quotas
  set is_manager = coalesce(p_is_manager, false)
  where user_id = p_user_id;

  if not found then
    raise exception 'Target user must exist in user_quotas';
  end if;

  update auth.users
  set raw_app_meta_data = jsonb_set(
    coalesce(raw_app_meta_data, '{}'::jsonb),
    '{is_manager}',
    to_jsonb(coalesce(p_is_manager, false)),
    true
  )
  where id = p_user_id;
end;
$$;

revoke all on function public.set_user_manager_flag(uuid, boolean) from public;
grant execute on function public.set_user_manager_flag(uuid, boolean) to authenticated, service_role;

do $$
begin
  if to_regclass('public.org_settings') is null then
    return;
  end if;

  execute 'drop policy if exists org_settings_manager_write on public.org_settings';
  execute $policy$
    create policy org_settings_manager_write
      on public.org_settings
      for all
      to authenticated
      using (
        exists (
          select 1
          from public.user_quotas uq
          where uq.user_id = (select auth.uid())
            and coalesce(uq.is_manager, false) = true
            and uq.deactivated_at is null
        )
        or (select public.is_admin())
      )
      with check (
        exists (
          select 1
          from public.user_quotas uq
          where uq.user_id = (select auth.uid())
            and coalesce(uq.is_manager, false) = true
            and uq.deactivated_at is null
        )
        or (select public.is_admin())
      )
  $policy$;
end $$;

do $$
begin
  if to_regclass('public.user_integrations') is null then
    return;
  end if;

  execute 'drop policy if exists user_integrations_select_own_or_manager on public.user_integrations';
  execute $policy$
    create policy user_integrations_select_own_or_manager
      on public.user_integrations
      for select
      to authenticated
      using (
        user_id = (select auth.uid())
        or exists (
          select 1
          from public.user_quotas uq
          where uq.user_id = (select auth.uid())
            and coalesce(uq.is_manager, false) = true
            and uq.deactivated_at is null
        )
        or (select public.is_admin())
      )
  $policy$;
end $$;

create or replace function public.pathfinder_can_access_owner(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select (select auth.uid()) is not null
    and (
      (select auth.uid()) = target_user_id
      or exists (
        select 1
        from public.user_quotas uq
        where uq.user_id = (select auth.uid())
          and coalesce(uq.is_manager, false) = true
          and uq.deactivated_at is null
      )
      or (select public.is_admin())
    );
$$;

revoke all on function public.pathfinder_can_access_owner(uuid) from public;
grant execute on function public.pathfinder_can_access_owner(uuid) to authenticated, service_role;

comment on function public.pathfinder_can_access_owner(uuid) is
  'Owners, active managers, and app_metadata admins. Ignores user_metadata.';

-- Same manager gate as is_manager(), inlined because this function is
-- security definer. user_metadata is not consulted.
create or replace function public.reassign_account_to_user(
    p_account_id bigint,
    p_to_user_id uuid,
    p_include_contacts boolean default true,
    p_include_contact_sequences boolean default false,
    p_include_activities boolean default false,
    p_include_deals boolean default false,
    p_include_tasks boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_quotas_manager boolean;
    v_jwt jsonb;
begin
    select coalesce(uq.is_manager, false)
    into v_quotas_manager
    from public.user_quotas uq
    where uq.user_id = (select auth.uid());

    v_jwt := (select auth.jwt());

    if not (
        coalesce(v_quotas_manager, false)
        or public.is_manager_from_jwt_meta(v_jwt -> 'app_metadata')
    ) then
        raise exception 'Only managers can reassign accounts';
    end if;

    if p_to_user_id is null then
        raise exception 'Target user is required';
    end if;

    if not exists (select 1 from public.accounts where id = p_account_id) then
        raise exception 'Account not found';
    end if;

    if not exists (select 1 from public.user_quotas where user_id = p_to_user_id) then
        raise exception 'Target user must exist in user_quotas';
    end if;

    update public.accounts
    set user_id = p_to_user_id
    where id = p_account_id;

    if p_include_contacts then
        update public.contacts
        set user_id = p_to_user_id
        where account_id = p_account_id;
    end if;

    if p_include_contact_sequences then
        update public.contact_sequences
        set user_id = p_to_user_id
        where contact_id in (
            select c.id
            from public.contacts c
            where c.account_id = p_account_id
        );
    end if;

    if p_include_activities then
        update public.activities
        set user_id = p_to_user_id
        where account_id = p_account_id;
    end if;

    if p_include_deals then
        update public.deals
        set user_id = p_to_user_id
        where account_id = p_account_id;
    end if;

    if p_include_tasks then
        update public.tasks
        set user_id = p_to_user_id
        where account_id = p_account_id;
    end if;

    return jsonb_build_object(
        'ok', true,
        'account_id', p_account_id,
        'to_user_id', p_to_user_id,
        'include_contacts', p_include_contacts,
        'include_contact_sequences', p_include_contact_sequences,
        'include_activities', p_include_activities,
        'include_deals', p_include_deals,
        'include_tasks', p_include_tasks
    );
end;
$$;

revoke all on function public.reassign_account_to_user(bigint, uuid, boolean, boolean, boolean, boolean, boolean) from public;
grant execute on function public.reassign_account_to_user(bigint, uuid, boolean, boolean, boolean, boolean, boolean) to authenticated;
