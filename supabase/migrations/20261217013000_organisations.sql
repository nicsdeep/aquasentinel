-- Unified administration (owner decision, 17 Dec 2026). Four administrator categories and no more:
--   Super administrator          = profiles.is_platform_admin (entire platform);
--   County administrator         = organisation_members row in an organisation of kind 'county';
--   Water company administrator  = ... of kind 'company';
--   Water committee administrator = ... of kind 'committee'.
-- The category is derived from these rows, never stored twice. Access to a water system comes only from an explicit
-- organisation_sites link (actual organisational relationship). County administrators get read-only operational
-- oversight of linked systems: never contact details, community contacts, SMS or customer records.
-- Expand-only: new type, tables, functions and additional permissive SELECT policies. Links and memberships end with
-- ended_at (soft), so nothing is ever deleted.

create type public.organisation_kind as enum ('county', 'company', 'committee');

create table public.organisations (
  id uuid primary key default gen_random_uuid(),
  kind public.organisation_kind not null,
  name text not null check (length(btrim(name)) between 2 and 120),
  -- The county a company or committee works in (context only; it grants the county nothing by itself).
  county_id uuid references public.organisations (id) on delete restrict,
  is_simulated boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (kind, name),
  check (county_id is null or kind <> 'county')
);
comment on table public.organisations is 'Counties, water companies and water committees that oversee or run water systems.';

create table public.organisation_sites (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  site_id uuid not null references public.sites (id) on delete cascade,
  linked_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  primary key (organisation_id, site_id)
);
create index organisation_sites_site on public.organisation_sites (site_id) where ended_at is null;
comment on table public.organisation_sites is 'Explicit link: this organisation oversees or runs this water system.';

create table public.organisation_members (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'admin' check (role = 'admin'),
  added_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  primary key (organisation_id, user_id)
);
create index organisation_members_user on public.organisation_members (user_id) where ended_at is null;
comment on table public.organisation_members is 'Administrators of an organisation. The organisation kind decides the administrator category.';

alter table public.organisations enable row level security;
alter table public.organisation_sites enable row level security;
alter table public.organisation_members enable row level security;

-- Helpers ------------------------------------------------------------------------------------------------------------
-- The caller's access to a water system through an organisation: 'company' or 'committee' (operational oversight),
-- 'county' (read-only oversight) or null. Active accounts only; ended links and memberships give nothing.
create function public._org_site_access(p_site uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when bool_or(o.kind = 'company') then 'company'
    when bool_or(o.kind = 'committee') then 'committee'
    when bool_or(o.kind = 'county') then 'county'
  end
  from public.organisation_sites s
  join public.organisations o on o.id = s.organisation_id
  join public.organisation_members m on m.organisation_id = o.id and m.ended_at is null
  where s.site_id = p_site and s.ended_at is null and m.user_id = (select auth.uid()) and public._is_active_account();
$$;

-- Administrator oversight only (no site roles, so a site's "committee" member role never reads as an organisation):
-- 'platform' for the Super administrator, otherwise the organisation access, or null.
create function public._oversight_access(p_site uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when public._is_platform_admin() then 'platform' else public._org_site_access(p_site) end;
$$;

-- One answer for "how may the caller see this water system": platform | company | committee | county |
-- the site role (admin, committee, operator, technician) | null.
create function public.site_access(p_site uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when public._is_platform_admin() then 'platform'
    else coalesce(public._org_site_access(p_site), public.site_role(p_site)::text)
  end;
$$;

create function public._is_org_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public._is_active_account() and exists (
    select 1 from public.organisation_members
    where organisation_id = p_org and user_id = (select auth.uid()) and ended_at is null);
$$;

-- Policies -------------------------------------------------------------------------------------------------------------
-- Visibility of one organisation: Super administrator, its own administrators, or members of a system it is linked to.
create function public._org_visible(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public._is_platform_admin() or public._is_org_admin(p_org)
    or exists (select 1 from public.organisation_sites s where s.organisation_id = p_org and s.ended_at is null
               and public.is_site_member(s.site_id));
$$;

create policy "Read visible organisations" on public.organisations for select to authenticated
  using (public._org_visible(id));
create policy "Read links of visible organisations" on public.organisation_sites for select to authenticated
  using (public._org_visible(organisation_id));
create policy "Platform admins and organisation admins read administrators" on public.organisation_members
  for select to authenticated using (public._org_visible(organisation_id) and (public.site_access(null) = 'platform'
    or public._is_org_admin(organisation_id)));

-- Operational oversight (additional permissive policies; existing member policies unchanged): the Super administrator
-- reads every water system, organisation administrators the systems linked to them.
create policy "Administrators read overseen sites" on public.sites for select to authenticated
  using (public._oversight_access(id) is not null);
create policy "Administrators read overseen assets" on public.assets for select to authenticated
  using (public._oversight_access(site_id) is not null);
create policy "Administrators read overseen devices" on public.devices for select to authenticated
  using (public._oversight_access(site_id) is not null);
create policy "Administrators read overseen readings" on public.readings for select to authenticated
  using (public._oversight_access(site_id) is not null);
create policy "Administrators read overseen rules" on public.alert_rules for select to authenticated
  using (public._oversight_access(site_id) is not null);
create policy "Administrators read overseen incidents" on public.incidents for select to authenticated
  using (public._oversight_access(site_id) is not null);
-- Activity history: the Super administrator and operating organisations (company, committee), never county oversight.
create policy "Administrators read overseen activity" on public.audit_log for select to authenticated
  using (public._oversight_access(site_id) in ('platform', 'company', 'committee'));

grant select on public.organisations, public.organisation_sites, public.organisation_members to authenticated;

-- RPCs -----------------------------------------------------------------------------------------------------------------
-- Every organisation the caller may act as (their own) or, for the Super administrator, view as.
create function public.admin_scopes()
returns table (id uuid, kind public.organisation_kind, name text, county_name text, is_simulated boolean,
               site_count integer, mine boolean)
language sql stable security definer set search_path = '' as $$
  select o.id, o.kind, o.name, c.name, o.is_simulated,
         (select count(*)::int from public.organisation_sites s where s.organisation_id = o.id and s.ended_at is null),
         public._is_org_admin(o.id)
  from public.organisations o
  left join public.organisations c on c.id = o.county_id
  where public._is_active_account() and (public._is_platform_admin() or public._is_org_admin(o.id))
  order by o.kind, o.name;
$$;

-- The water systems in one scope the caller may see: a whole organisation, or the whole platform (p_org null,
-- Super administrator only).
create function public.scope_sites(p_org uuid default null)
returns table (id uuid, name text, location text, is_simulated boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, s.name, s.location, s.is_simulated
  from public.sites s
  where public._is_active_account() and (
    (p_org is null and public._is_platform_admin())
    or (p_org is not null and (public._is_platform_admin() or public._is_org_admin(p_org))
        and exists (select 1 from public.organisation_sites l
                    where l.organisation_id = p_org and l.site_id = s.id and l.ended_at is null)))
  order by s.name;
$$;

-- View as (Super administrator): audited start and exit. The preview itself is read-only screen state; the database
-- grants nothing new because the platform administrator may already read everything.
create function public.admin_view_as(p_org uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_org public.organisations;
begin
  if not public._is_platform_admin() then return 'not_authorised'; end if;
  if p_org is null then
    perform public._audit((select auth.uid()), 'web', null, 'organisation', null, 'view_as_ended', '{}'::jsonb);
    return 'ok';
  end if;
  select * into v_org from public.organisations where id = p_org;
  if not found then return 'not_found'; end if;
  perform public._audit((select auth.uid()), 'web', null, 'organisation', v_org.id, 'view_as_started',
    jsonb_build_object('kind', v_org.kind, 'name', v_org.name));
  return 'ok';
end;
$$;

-- Organisation management: Super administrator with a recent code; audited.
create function public.admin_org_save(p_id uuid, p_kind public.organisation_kind, p_name text, p_county uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_name text := btrim(coalesce(p_name, ''));
begin
  if not public._is_platform_admin() then return jsonb_build_object('ok', false, 'error', 'not_authorised'); end if;
  if not public._recent_otp_sign_in() then return jsonb_build_object('ok', false, 'error', 'reauth_required'); end if;
  if length(v_name) < 2 or length(v_name) > 120 then return jsonb_build_object('ok', false, 'error', 'invalid_name'); end if;
  if p_county is not null and (p_kind = 'county' or not exists (
      select 1 from public.organisations where id = p_county and kind = 'county')) then
    return jsonb_build_object('ok', false, 'error', 'invalid_county');
  end if;
  if exists (select 1 from public.organisations where kind = p_kind and lower(name) = lower(v_name)
             and id is distinct from p_id) then
    return jsonb_build_object('ok', false, 'error', 'duplicate');
  end if;
  if p_id is null then
    insert into public.organisations (kind, name, county_id, created_by)
    values (p_kind, v_name, p_county, (select auth.uid())) returning id into v_id;
    perform public._audit((select auth.uid()), 'web', null, 'organisation', v_id, 'organisation_added',
      jsonb_build_object('kind', p_kind, 'name', v_name));
  else
    update public.organisations set name = v_name, county_id = case when kind = 'county' then null else p_county end
    where id = p_id returning id into v_id;
    if v_id is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
    perform public._audit((select auth.uid()), 'web', null, 'organisation', v_id, 'organisation_updated',
      jsonb_build_object('name', v_name));
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

create function public.admin_org_link_site(p_org uuid, p_site uuid, p_linked boolean) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not public._is_platform_admin() then return 'not_authorised'; end if;
  if not public._recent_otp_sign_in() then return 'reauth_required'; end if;
  if not exists (select 1 from public.organisations where id = p_org)
     or not exists (select 1 from public.sites where id = p_site) then return 'not_found'; end if;
  if p_linked then
    insert into public.organisation_sites (organisation_id, site_id, linked_by)
    values (p_org, p_site, (select auth.uid()))
    on conflict (organisation_id, site_id) do update set ended_at = null, linked_by = excluded.linked_by;
  else
    update public.organisation_sites set ended_at = now()
    where organisation_id = p_org and site_id = p_site and ended_at is null;
  end if;
  perform public._audit((select auth.uid()), 'web', p_site, 'organisation', p_org,
    case when p_linked then 'organisation_site_linked' else 'organisation_site_unlinked' end, '{}'::jsonb);
  return 'ok';
end;
$$;

create function public.admin_org_member_set(p_org uuid, p_user uuid, p_member boolean) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not public._is_platform_admin() then return 'not_authorised'; end if;
  if not public._recent_otp_sign_in() then return 'reauth_required'; end if;
  if not exists (select 1 from public.organisations where id = p_org) then return 'not_found'; end if;
  if not exists (select 1 from public.profiles where id = p_user and account_status <> 'deleted') then
    return 'not_found';
  end if;
  if p_member then
    insert into public.organisation_members (organisation_id, user_id, added_by)
    values (p_org, p_user, (select auth.uid()))
    on conflict (organisation_id, user_id) do update set ended_at = null, added_by = excluded.added_by;
  else
    update public.organisation_members set ended_at = now()
    where organisation_id = p_org and user_id = p_user and ended_at is null;
  end if;
  perform public._audit((select auth.uid()), 'web', null, 'organisation', p_org,
    case when p_member then 'organisation_admin_added' else 'organisation_admin_removed' end,
    jsonb_build_object('user_id', p_user));
  return 'ok';
end;
$$;

-- Administrators of one organisation, with names (Super administrator or that organisation's administrators).
create function public.admin_org_members(p_org uuid)
returns table (user_id uuid, full_name text, account_status public.account_status, since timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.full_name, p.account_status, m.created_at
  from public.organisation_members m join public.profiles p on p.id = m.user_id
  where m.organisation_id = p_org and m.ended_at is null
    and (public._is_platform_admin() or public._is_org_admin(p_org))
  order by p.full_name;
$$;

revoke all on function public._org_site_access(uuid), public._oversight_access(uuid), public._is_org_admin(uuid), public._org_visible(uuid) from public, anon;
grant execute on function public._org_site_access(uuid), public._oversight_access(uuid), public._is_org_admin(uuid), public._org_visible(uuid), public.site_access(uuid),
  public.admin_scopes(), public.scope_sites(uuid), public.admin_view_as(uuid),
  public.admin_org_save(uuid, public.organisation_kind, text, uuid), public.admin_org_link_site(uuid, uuid, boolean),
  public.admin_org_member_set(uuid, uuid, boolean), public.admin_org_members(uuid) to authenticated;

alter publication supabase_realtime add table public.organisations, public.organisation_sites, public.organisation_members;

-- Demonstration environment only: the county and the committee of the simulated Ngomano system, marked simulated.
-- No water company is invented.
do $$
declare
  v_site constant uuid := '5a1e0000-0000-4000-8000-000000000001';
  v_county uuid;
  v_committee uuid;
begin
  if not exists (select 1 from public.sites where id = v_site and is_simulated) then return; end if;
  insert into public.organisations (kind, name, is_simulated) values ('county', 'Makueni County', true)
  returning id into v_county;
  insert into public.organisations (kind, name, county_id, is_simulated)
  values ('committee', 'Ngomano Water Committee', v_county, true) returning id into v_committee;
  insert into public.organisation_sites (organisation_id, site_id) values (v_county, v_site), (v_committee, v_site);
end;
$$;
