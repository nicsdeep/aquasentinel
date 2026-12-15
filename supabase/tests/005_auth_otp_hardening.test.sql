-- Database tests (pgTAP): verified phone sync and the recent-sign-in requirement for administrator changes.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(9);

\set site '5a1e0000-0000-4000-8000-000000000001'
\set tech '5a1e0000-0000-4000-8000-0000000000a2'
\set boss '00000000-0000-4000-8000-0000000000fd'
\set other '00000000-0000-4000-8000-0000000000fe'

create function pg_temp.act_as(p_user uuid, p_signed_in_seconds_ago integer) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'amr', json_build_array(json_build_object('method', 'otp',
      'timestamp', extract(epoch from now())::bigint - p_signed_in_seconds_ago)))::text, true);
  set local role authenticated;
$$;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000000', :'boss', 'authenticated', 'authenticated', 'boss@example.com', '',
   '{"full_name": "Platform Admin"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', :'other', 'authenticated', 'authenticated', 'other@example.com', '',
   '{"full_name": "Other Person"}', now(), now());
select public._grant_platform_owner(:'boss');

-- 1. Verified phone sync
update auth.users set phone = '254700000111' where id = :'boss';
select is((select phone_e164 from public.profiles where id = :'boss'), null,
  'An unverified phone number is not copied to the profile');
update auth.users set phone_confirmed_at = now() where id = :'boss';
select is((select phone_e164 from public.profiles where id = :'boss'), '+254700000111',
  'A phone verified by Supabase Auth is copied to the same profile in E.164');
select ok(exists (select 1 from public.audit_log where entity_id = :'boss' and action = 'phone_verified'),
  'Phone verification is audited (without any code)');
update public.profiles set phone_e164 = '+254700000222' where id = :'other';
update auth.users set phone = '254700000222', phone_confirmed_at = now() where id = :'boss';
select is((select phone_e164 from public.profiles where id = :'boss'), '+254700000111',
  'A number already held by another profile is never copied over');
select is((select phone_e164 from public.profiles where id = :'other'), '+254700000222', 'and stays with its holder');

-- 2. Recent sign-in for administrator changes
select pg_temp.act_as(:'boss', 3600);
select is(public.admin_set_member_role(:'site', :'tech', 'committee'), 'reauth_required',
  'A role change an hour after sign-in needs a fresh code');
select is(public.admin_update_profile(:'tech', 'New Name', 'en'), 'reauth_required',
  'A profile change an hour after sign-in needs a fresh code');
select is(public.switch_my_role(:'site', 'technician'), 'reauth_required', 'The legacy role switch needs a fresh code too');
reset role;
select pg_temp.act_as(:'boss', 60);
select is(public.admin_set_member_role(:'site', :'tech', 'committee'), 'ok', 'A role change just after sign-in works');
reset role;

select * from finish();
rollback;
