-- Database tests (pgTAP): adding people from the People console (platform admin + recent code, audited).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(8);

\set site '5a1e0000-0000-4000-8000-000000000001'
\set tech '5a1e0000-0000-4000-8000-0000000000a2'
\set boss '00000000-0000-4000-8000-0000000000fd'
\set newbie '00000000-0000-4000-8000-0000000000fc'

create function pg_temp.act_as(p_user uuid, p_signed_in_seconds_ago integer) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'amr', json_build_array(json_build_object('method', 'otp',
      'timestamp', extract(epoch from now())::bigint - p_signed_in_seconds_ago)))::text, true);
  set local role authenticated;
$$;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_user_meta_data, raw_app_meta_data,
  created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000000', :'boss', 'authenticated', 'authenticated', 'boss@example.com', '',
   '{"full_name": "Platform Admin"}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', :'newbie', 'authenticated', 'authenticated', null, '',
   '{"full_name": "New Technician"}', '{"phone_e164": "+254700000444"}', now(), now());
select public._grant_platform_owner(:'boss');

select is((select phone_e164 from public.profiles where id = :'newbie'), '+254700000444',
  'An account created by the server gets its trusted phone number on the profile');

-- 1. Not an administrator
select pg_temp.act_as(:'tech', 60);
select is(public.admin_can_add_people(), 'not_authorised', 'A non-admin may not add people');
select is(public.admin_add_member(:'site', :'newbie', 'technician'), 'not_authorised', 'and cannot add a member');
reset role;

-- 2. Administrator without a recent code
select pg_temp.act_as(:'boss', 3600);
select is(public.admin_can_add_people(), 'reauth_required', 'Adding people an hour after sign-in needs a fresh code');
select is(public.admin_add_member(:'site', :'newbie', 'technician'), 'reauth_required', 'for the membership too');
reset role;

-- 3. Administrator with a recent code
select pg_temp.act_as(:'boss', 60);
select is(public.admin_add_member(:'site', :'newbie', 'technician'), 'ok', 'The administrator adds a technician');
select is(public.admin_add_member(:'site', :'newbie', 'operator'), 'already_member', 'The same person is not added twice');
reset role;
select ok(exists (select 1 from public.audit_log where entity_id = :'newbie' and action = 'member_added'
  and actor_id = :'boss'), 'Adding a person is audited with the administrator who did it');

select * from finish();
rollback;
