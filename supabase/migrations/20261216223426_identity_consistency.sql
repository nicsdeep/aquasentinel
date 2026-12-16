-- Identity consistency (owner's request, 16 Dec 2026). Expand-only: functions and a profile backfill, no new table.
--
-- One person = one UUID. Each fact has one source of truth:
--   profiles      → name, language, account status        (AquaSentinel writes it, audited)
--   auth.users    → email, phone, sign-in                  (Supabase Auth Admin API; a verified phone is copied to the
--                                                           profile by on_auth_user_phone_verified)
--   site_members  → role on each site
-- Supabase Auth keeps two mirrors that the Auth Admin API writes from the server: the display name
-- (raw_user_meta_data.full_name) and the ban that matches a non-active status. admin_identity_drift() lists every place
-- where the two disagree, so the server can repair it and tests can prove there is none.

-- 1. Every sign-in account has a profile (same rules as handle_new_user). Idempotent.
insert into public.profiles (id, full_name, phone_e164, locale, is_demo)
select u.id,
       coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), split_part(u.email, '@', 1), 'User'),
       case when u.phone_confirmed_at is not null and ('+' || ltrim(u.phone, '+')) ~ '^\+[1-9][0-9]{7,14}$'
                 and not exists (select 1 from public.profiles o where o.phone_e164 = '+' || ltrim(u.phone, '+'))
            then '+' || ltrim(u.phone, '+') end,
       case when u.raw_user_meta_data ->> 'locale' = 'sw' then 'sw' else 'en' end,
       coalesce((u.raw_app_meta_data ->> 'is_demo')::boolean, false)
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id);

-- 2. Where Supabase Auth and AquaSentinel disagree (platform administrator only; read-only).
create function public.admin_identity_drift()
returns table (user_id uuid, kind text, detail text)
language sql stable security definer set search_path = '' as $$
  select d.user_id, d.kind, d.detail from (
    select u.id as user_id, 'missing_profile'::text as kind, null::text as detail
    from auth.users u where not exists (select 1 from public.profiles p where p.id = u.id)
    union all
    select p.id, 'name_mismatch', null
    from public.profiles p join auth.users u on u.id = p.id
    -- A soft-deleted Supabase Auth account has its metadata erased by Auth itself (the privacy outcome we want).
    where u.deleted_at is null and coalesce(u.raw_user_meta_data ->> 'full_name', '') is distinct from p.full_name
    union all
    select p.id, 'ban_mismatch', p.account_status::text
    from public.profiles p join auth.users u on u.id = p.id
    where (p.account_status <> 'active')
          is distinct from (coalesce(u.banned_until > now(), false) or u.deleted_at is not null)
    union all
    select p.id, 'phone_mismatch', null
    from public.profiles p join auth.users u on u.id = p.id
    where p.account_status <> 'deleted' and u.phone_confirmed_at is not null and coalesce(u.phone, '') <> ''
      and p.phone_e164 is distinct from '+' || ltrim(u.phone, '+')
    union all
    select p.id, 'no_membership', null
    from public.profiles p
    where p.account_status <> 'deleted' and not exists (select 1 from public.site_members m where m.user_id = p.id)
  ) d
  where public._is_platform_admin();
$$;

-- 3. The user list also shows accounts that are on no site (role null), so nothing in Supabase Auth is invisible to the
--    platform administrator. Members of other sites stay hidden (organisation isolation).
create or replace function public.admin_list_users(p_site uuid)
returns table (user_id uuid, full_name text, email text, phone_masked text, has_phone boolean, role public.member_role,
               account_status public.account_status, last_sign_in_at timestamptz, created_at timestamptz,
               is_platform_admin boolean)
language sql stable security definer set search_path = '' as $$
  select p.id, p.full_name, case when p.account_status = 'deleted' then null else u.email::text end,
         public.mask_phone(p.phone_e164), p.phone_e164 is not null, m.role, p.account_status, u.last_sign_in_at,
         coalesce(m.created_at, u.created_at), p.is_platform_admin
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.site_members m on m.user_id = p.id and m.site_id = p_site
  where public._is_platform_admin()
    and (m.user_id is not null
         or not exists (select 1 from public.site_members o where o.user_id = p.id))
  order by p.full_name;
$$;

revoke all on function public.admin_identity_drift() from public, anon;
grant execute on function public.admin_identity_drift() to authenticated;
