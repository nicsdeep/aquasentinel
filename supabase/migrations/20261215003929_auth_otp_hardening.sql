-- Passwordless OTP authentication hardening (owner decision, 15 Dec 2026).
-- Additive and backward compatible with the deployed app: one trigger and functions; no tables, no data removed.
--
-- 1. Verified phone -> profile. A phone number reaches auth.users only after Supabase Auth has verified a code sent
--    to it (sign-in or phone change). That verified number is copied to profiles.phone_e164, so SMS sign-in and SMS
--    identity use the same account as email. Never taken from sign-up input; no codes are stored or logged here.
-- 2. Recent sign-in for administrator changes. Changing a role or profile (and the legacy role switch) needs a
--    one-time-code sign-in within the last 15 minutes, read from the signed session token (amr claim). Otherwise the
--    function returns 'reauth_required' and the app asks the administrator to confirm with a new code.

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Verified phone sync
-- ---------------------------------------------------------------------------------------------------------------
create function public.handle_verified_phone() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_phone text;
  v_site uuid;
begin
  if new.phone is null or new.phone = '' or new.phone_confirmed_at is null then return new; end if;
  if tg_op = 'UPDATE' and old.phone is not distinct from new.phone
     and old.phone_confirmed_at is not distinct from new.phone_confirmed_at then
    return new;
  end if;
  v_phone := case when left(new.phone, 1) = '+' then new.phone else '+' || new.phone end;
  if v_phone !~ '^\+[1-9][0-9]{7,14}$' then return new; end if;
  -- One number belongs to one person: never move a number that another profile already holds.
  if exists (select 1 from public.profiles where phone_e164 = v_phone and id <> new.id) then return new; end if;
  update public.profiles set phone_e164 = v_phone where id = new.id and phone_e164 is distinct from v_phone;
  if found then
    for v_site in select site_id from public.site_members where user_id = new.id loop
      perform public._audit(new.id, 'system', v_site, 'profile', new.id, 'phone_verified', '{}'::jsonb);
    end loop;
  end if;
  return new;
end;
$$;

create trigger on_auth_user_phone_verified after insert or update of phone, phone_confirmed_at on auth.users
  for each row execute function public.handle_verified_phone();

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Recent one-time-code sign-in for administrator changes
-- ---------------------------------------------------------------------------------------------------------------
create function public._recent_otp_sign_in(p_max_age_seconds integer default 900) returns boolean
language sql stable set search_path = '' as $$
  select coalesce((
    select max((a ->> 'timestamp')::bigint)
    from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a
    where a ->> 'method' in ('otp', 'magiclink')
  ) >= extract(epoch from now())::bigint - p_max_age_seconds, false);
$$;

create or replace function public.switch_my_role(p_site uuid, p_role public.member_role) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_old public.member_role;
begin
  if not public._is_platform_admin() then return 'not_authorised'; end if;
  if not public._recent_otp_sign_in() then return 'reauth_required'; end if;
  if not exists (select 1 from public.sites where id = p_site) then return 'unknown_site'; end if;
  select role into v_old from public.site_members where site_id = p_site and user_id = (select auth.uid());
  insert into public.site_members (site_id, user_id, role) values (p_site, (select auth.uid()), p_role)
    on conflict (site_id, user_id) do update set role = excluded.role;
  perform public._audit((select auth.uid()), 'web', p_site, 'profile', (select auth.uid()), 'role_switched',
    jsonb_build_object('from', v_old, 'to', p_role));
  return 'ok';
end;
$$;

create or replace function public.admin_set_member_role(p_site uuid, p_user uuid, p_role public.member_role) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_old public.member_role;
begin
  if not public._is_platform_admin() then return 'not_authorised'; end if;
  if not public._recent_otp_sign_in() then return 'reauth_required'; end if;
  select role into v_old from public.site_members where site_id = p_site and user_id = p_user;
  if v_old is null then return 'not_a_member'; end if;
  update public.site_members set role = p_role where site_id = p_site and user_id = p_user;
  perform public._audit((select auth.uid()), 'web', p_site, 'profile', p_user, 'member_role_changed',
    jsonb_build_object('from', v_old, 'to', p_role));
  return 'ok';
end;
$$;

create or replace function public.admin_update_profile(p_user uuid, p_full_name text, p_locale text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_site uuid;
begin
  if not public._is_platform_admin() then return 'not_authorised'; end if;
  if not public._recent_otp_sign_in() then return 'reauth_required'; end if;
  if length(trim(coalesce(p_full_name, ''))) not between 1 and 120 then return 'invalid_name'; end if;
  if p_locale not in ('en', 'sw') then return 'invalid_locale'; end if;
  update public.profiles set full_name = trim(p_full_name), locale = p_locale where id = p_user;
  if not found then return 'not_found'; end if;
  for v_site in select site_id from public.site_members where user_id = p_user loop
    perform public._audit((select auth.uid()), 'web', v_site, 'profile', p_user, 'profile_updated',
      jsonb_build_object('full_name', trim(p_full_name), 'locale', p_locale));
  end loop;
  return 'ok';
end;
$$;

-- Internal helpers are not callable from the API; the replaced functions keep their existing grants.
revoke execute on function public.handle_verified_phone(), public._recent_otp_sign_in(integer)
  from public, anon, authenticated;
