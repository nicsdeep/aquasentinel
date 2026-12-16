-- User management in the app (owner's brief and mockups, 16 Dec 2026). Expand-only: one enum, two columns, functions.
--
-- Account states: active, suspended, inactive, deleted ("pending invitation" = active and never signed in, derived).
-- Enforcement is in the database, not the screen: every RLS policy and role-checked function goes through
-- is_site_member / site_role / _is_platform_admin, which now require an active account, so a suspended, inactive or
-- deleted person loses access at once, even with a session that is still open. The server route also bans the
-- Supabase Auth account, so no new sign-in or session refresh is possible.
-- Deleting is a safe soft delete: the profile is anonymised and blocked, and every incident, reading, SMS and audit
-- record that points to it is kept. No row is removed.

create type public.account_status as enum ('active', 'suspended', 'inactive', 'deleted');

alter table public.profiles
  add column account_status public.account_status not null default 'active',
  add column status_changed_at timestamptz;
grant select (account_status) on public.profiles to authenticated;

-- 1. Access requires an active account --------------------------------------------------------------------------
create or replace function public._is_active_account() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select account_status = 'active' from public.profiles where id = (select auth.uid())), false);
$$;

create or replace function public.is_site_member(p_site_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.site_members m join public.profiles p on p.id = m.user_id
                 where m.site_id = p_site_id and m.user_id = (select auth.uid()) and p.account_status = 'active');
$$;

create or replace function public.site_role(p_site_id uuid) returns public.member_role
language sql stable security definer set search_path = '' as $$
  select m.role from public.site_members m join public.profiles p on p.id = m.user_id
  where m.site_id = p_site_id and m.user_id = (select auth.uid()) and p.account_status = 'active';
$$;

create or replace function public._is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select is_platform_admin and account_status = 'active' from public.profiles
                   where id = (select auth.uid())), false);
$$;

alter policy "Read own profile and co-members" on public.profiles
  using (id = (select auth.uid()) or (public._is_active_account() and exists (
    select 1 from public.site_members mine join public.site_members theirs using (site_id)
    where mine.user_id = (select auth.uid()) and theirs.user_id = profiles.id)));

-- 2. Safeguards ---------------------------------------------------------------------------------------------------
-- True when taking this person's access away would leave no active administrator: the last active platform
-- administrator, or the last active 'admin' member of one of their sites.
create function public._is_last_admin(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select
    (exists (select 1 from public.profiles where id = p_user and is_platform_admin and account_status = 'active')
     and not exists (select 1 from public.profiles where is_platform_admin and account_status = 'active' and id <> p_user))
    or exists (
      select 1 from public.site_members m
      where m.user_id = p_user and m.role = 'admin'
        and not exists (select 1 from public.site_members o join public.profiles p on p.id = o.user_id
                        where o.site_id = m.site_id and o.role = 'admin' and o.user_id <> p_user
                          and p.account_status = 'active'));
$$;

-- Role changes keep at least one active administrator on each site.
create or replace function public.admin_set_member_role(p_site uuid, p_user uuid, p_role public.member_role) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_old public.member_role;
begin
  if not public._is_platform_admin() then return 'not_authorised'; end if;
  if not public._recent_otp_sign_in() then return 'reauth_required'; end if;
  select role into v_old from public.site_members where site_id = p_site and user_id = p_user;
  if v_old is null then return 'not_a_member'; end if;
  if v_old = 'admin' and p_role <> 'admin' and not exists (
       select 1 from public.site_members o join public.profiles p on p.id = o.user_id
       where o.site_id = p_site and o.role = 'admin' and o.user_id <> p_user and p.account_status = 'active') then
    return 'last_admin';
  end if;
  update public.site_members set role = p_role where site_id = p_site and user_id = p_user;
  perform public._audit((select auth.uid()), 'web', p_site, 'profile', p_user, 'member_role_changed',
    jsonb_build_object('from', v_old, 'to', p_role));
  return 'ok';
end;
$$;

-- 3. Reading the user list --------------------------------------------------------------------------------------
create function public.admin_list_users(p_site uuid)
returns table (user_id uuid, full_name text, email text, phone_masked text, has_phone boolean, role public.member_role,
               account_status public.account_status, last_sign_in_at timestamptz, created_at timestamptz,
               is_platform_admin boolean)
language sql stable security definer set search_path = '' as $$
  select m.user_id, p.full_name, case when p.account_status = 'deleted' then null else u.email::text end,
         public.mask_phone(p.phone_e164), p.phone_e164 is not null, m.role, p.account_status, u.last_sign_in_at,
         m.created_at, p.is_platform_admin
  from public.site_members m
  join public.profiles p on p.id = m.user_id
  join auth.users u on u.id = m.user_id
  where m.site_id = p_site and public._is_platform_admin()
  order by p.full_name;
$$;

-- Full contact details for the edit drawer only (platform administrator).
create function public.admin_get_user(p_user uuid)
returns table (user_id uuid, full_name text, email text, phone_e164 text, locale text,
               account_status public.account_status, last_sign_in_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.full_name, u.email::text, p.phone_e164, p.locale, p.account_status, u.last_sign_in_at
  from public.profiles p join auth.users u on u.id = p.id
  where p.id = p_user and public._is_platform_admin();
$$;

-- What a person is linked to, shown before deletion (all of it is kept).
create function public.admin_user_footprint(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not public._is_platform_admin() then null else jsonb_build_object(
    'incidents', (select count(*) from public.incidents
                  where acknowledged_by = p_user or assigned_to = p_user or closed_by = p_user),
    'sms', (select count(*) from public.sms_messages where profile_id = p_user),
    'activity', (select count(*) from public.audit_log where actor_id = p_user)) end;
$$;

-- 4. Status changes -------------------------------------------------------------------------------------------------
create function public.admin_set_account_status(p_user uuid, p_status public.account_status) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_old public.account_status;
  v_site uuid;
begin
  if not public._is_platform_admin() then return 'not_authorised'; end if;
  if not public._recent_otp_sign_in() then return 'reauth_required'; end if;
  if p_status not in ('active', 'suspended', 'inactive') then return 'invalid_status'; end if;
  if p_user = (select auth.uid()) then return 'cannot_change_self'; end if;
  select account_status into v_old from public.profiles where id = p_user for update;
  if v_old is null then return 'not_found'; end if;
  if v_old = 'deleted' then return 'deleted'; end if;
  if v_old = p_status then return 'ok'; end if;
  if p_status <> 'active' and public._is_last_admin(p_user) then return 'last_admin'; end if;
  update public.profiles set account_status = p_status, status_changed_at = now() where id = p_user;
  for v_site in select site_id from public.site_members where user_id = p_user loop
    perform public._audit((select auth.uid()), 'web', v_site, 'profile', p_user, 'account_status_changed',
      jsonb_build_object('from', v_old, 'to', p_status));
  end loop;
  if not found then
    perform public._audit((select auth.uid()), 'web', null, 'profile', p_user, 'account_status_changed',
      jsonb_build_object('from', v_old, 'to', p_status));
  end if;
  return 'ok';
end;
$$;

-- Soft delete: anonymise and block; every linked record stays. The server route also bans the sign-in account and
-- removes its email and number, so the number can be added again for someone else later.
create function public.admin_delete_user(p_user uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_old public.account_status;
  v_site uuid;
  v_footprint jsonb;
begin
  if not public._is_platform_admin() then return 'not_authorised'; end if;
  if not public._recent_otp_sign_in() then return 'reauth_required'; end if;
  if p_user = (select auth.uid()) then return 'cannot_change_self'; end if;
  select account_status into v_old from public.profiles where id = p_user for update;
  if v_old is null then return 'not_found'; end if;
  if v_old = 'deleted' then return 'ok'; end if;
  if public._is_last_admin(p_user) then return 'last_admin'; end if;
  v_footprint := public.admin_user_footprint(p_user);
  update public.profiles
  set account_status = 'deleted', status_changed_at = now(), full_name = 'Deleted user', phone_e164 = null
  where id = p_user;
  for v_site in select site_id from public.site_members where user_id = p_user loop
    perform public._audit((select auth.uid()), 'web', v_site, 'profile', p_user, 'user_deleted',
      jsonb_build_object('from', v_old, 'kept', v_footprint));
  end loop;
  if not found then
    perform public._audit((select auth.uid()), 'web', null, 'profile', p_user, 'user_deleted',
      jsonb_build_object('from', v_old, 'kept', v_footprint));
  end if;
  return 'ok';
end;
$$;

-- Invitations: an SMS with the sign-in link, for active people who have never signed in. At most one a minute.
create function public.admin_invitation_check(p_user uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  v_status public.account_status;
  v_phone text;
begin
  if not public._is_platform_admin() then return 'not_authorised'; end if;
  if not public._recent_otp_sign_in() then return 'reauth_required'; end if;
  select account_status, phone_e164 into v_status, v_phone from public.profiles where id = p_user;
  if v_status is null then return 'not_found'; end if;
  if v_status <> 'active' then return 'not_active'; end if;
  if v_phone is null then return 'no_phone'; end if;
  if (select last_sign_in_at from auth.users where id = p_user) is not null then return 'already_signed_in'; end if;
  if exists (select 1 from public.audit_log where entity_id = p_user and action = 'invitation_sent'
             and occurred_at > now() - interval '60 seconds') then return 'too_soon'; end if;
  return 'ok';
end;
$$;

create function public.admin_record_invitation(p_user uuid, p_outcome text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_site uuid;
  v_action text := case when p_outcome = 'sent' then 'invitation_sent' else 'invitation_failed' end;
begin
  if not public._is_platform_admin() then return 'not_authorised'; end if;
  for v_site in select site_id from public.site_members where user_id = p_user loop
    perform public._audit((select auth.uid()), 'web', v_site, 'profile', p_user, v_action,
      jsonb_build_object('channel', 'sms', 'outcome', left(coalesce(p_outcome, ''), 80)));
  end loop;
  return 'ok';
end;
$$;

-- Edits made in the drawer (name and contact) are audited by admin_update_profile and this function.
create function public.admin_record_contact_change(p_user uuid, p_fields text[]) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_site uuid;
begin
  if not public._is_platform_admin() then return 'not_authorised'; end if;
  for v_site in select site_id from public.site_members where user_id = p_user loop
    perform public._audit((select auth.uid()), 'web', v_site, 'profile', p_user, 'contact_changed',
      jsonb_build_object('fields', to_jsonb(p_fields)));
  end loop;
  return 'ok';
end;
$$;

revoke all on function public._is_active_account(), public._is_last_admin(uuid) from public, anon, authenticated;
grant execute on function public._is_active_account() to authenticated;
revoke all on function public.admin_list_users(uuid), public.admin_get_user(uuid), public.admin_user_footprint(uuid),
  public.admin_set_account_status(uuid, public.account_status), public.admin_delete_user(uuid),
  public.admin_invitation_check(uuid), public.admin_record_invitation(uuid, text),
  public.admin_record_contact_change(uuid, text[]) from public, anon;
grant execute on function public.admin_list_users(uuid), public.admin_get_user(uuid), public.admin_user_footprint(uuid),
  public.admin_set_account_status(uuid, public.account_status), public.admin_delete_user(uuid),
  public.admin_invitation_check(uuid), public.admin_record_invitation(uuid, text),
  public.admin_record_contact_change(uuid, text[]) to authenticated;

-- Status and name changes reach the Users screen and the person's own open app at once (rows still filtered by RLS;
-- columns without a select grant, such as the phone number, are not sent).
alter publication supabase_realtime add table public.profiles;
