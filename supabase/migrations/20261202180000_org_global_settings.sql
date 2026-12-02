-- CRM-wide brand, links, and AI default prompts.
-- Companion to org_settings (feature flags only). One row per deployment (id = 1).
-- Does not seed a customer identity. Existing deployments that need the previous
-- copy can run supabase/optional/seed_org_global_settings_existing_gpc.sql.
-- Until that seed runs, application code uses neutral fallbacks and does not throw
-- if this table is missing.

create table if not exists public.org_global_settings (
  id integer primary key default 1,
  company_name text not null default '',
  company_short_name text not null default '',
  salesforce_base_url text not null default '',
  salesforce_quote_report_url text not null default '',
  sharepoint_graphics_url text not null default '',
  proofing_email text not null default '',
  fiber_proposals_enabled boolean not null default false,
  signature_placeholder text not null default '',
  brand jsonb not null default '{}'::jsonb,
  proposal_brand jsonb not null default '{}'::jsonb,
  ai_prompts jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid null references auth.users (id) on delete set null,
  constraint org_global_settings_singleton check (id = 1),
  constraint org_global_settings_brand_object check (jsonb_typeof(brand) = 'object'),
  constraint org_global_settings_proposal_brand_object check (jsonb_typeof(proposal_brand) = 'object'),
  constraint org_global_settings_ai_prompts_object check (jsonb_typeof(ai_prompts) = 'object')
);

comment on table public.org_global_settings is
  'Singleton CRM defaults for company identity, export brand, external links, and AI system prompts. Per-user overrides stay in user_ai_profiles.';

insert into public.org_global_settings (id)
values (1)
on conflict (id) do nothing;

create or replace function public.touch_org_global_settings()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

comment on function public.touch_org_global_settings() is
  'Sets org_global_settings.updated_at. Not called directly by clients.';

drop trigger if exists trg_org_global_settings_set_updated_at on public.org_global_settings;
create trigger trg_org_global_settings_set_updated_at
before update on public.org_global_settings
for each row
execute function public.touch_org_global_settings();

alter table public.org_global_settings enable row level security;

drop policy if exists org_global_settings_select_authenticated on public.org_global_settings;
create policy org_global_settings_select_authenticated
  on public.org_global_settings
  for select
  to authenticated
  using (true);

-- Managers (user_quotas.is_manager) and metadata admins can write.
-- Does not consult user_metadata.is_manager; that check is a separate fix.
drop policy if exists org_global_settings_manager_write on public.org_global_settings;
create policy org_global_settings_manager_write
  on public.org_global_settings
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
    or coalesce((auth.jwt() -> 'user_metadata' ->> 'is_admin')::boolean, false) = true
  )
  with check (
    exists (
      select 1
      from public.user_quotas uq
      where uq.user_id = (select auth.uid())
        and coalesce(uq.is_manager, false) = true
        and uq.deactivated_at is null
    )
    or coalesce((auth.jwt() -> 'user_metadata' ->> 'is_admin')::boolean, false) = true
  );

revoke all on table public.org_global_settings from public, anon;
grant select, insert, update, delete on table public.org_global_settings to authenticated;
grant select, insert, update, delete on table public.org_global_settings to service_role;

revoke all on function public.touch_org_global_settings() from public, anon;
grant execute on function public.touch_org_global_settings() to authenticated, service_role;
