-- Database tests (pgTAP): Supabase Auth and AquaSentinel stay consistent (one UUID, one source of truth per fact).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(10);

\set site '5a1e0000-0000-4000-8000-000000000001'
\set tech '5a1e0000-0000-4000-8000-0000000000a2'
\set boss '00000000-0000-4000-8000-0000000000fd'
\set loner '00000000-0000-4000-8000-0000000000f1'

create function pg_temp.act_as(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'amr', json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint)))::text, true);
  set local role authenticated;
$$;
create function pg_temp.drift(p_kind text, p_user uuid) returns boolean language sql as $$
  select exists (select 1 from public.admin_identity_drift() where kind = p_kind and user_id = p_user);
$$;
grant execute on function pg_temp.drift(text, uuid) to authenticated;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000000', :'boss', 'authenticated', 'authenticated', 'boss@example.com', '',
   '{"full_name": "Platform Admin"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', :'loner', 'authenticated', 'authenticated', 'loner@example.com', '',
   '{"full_name": "On No Site"}', now(), now());
select public._grant_platform_owner(:'boss');
-- Make the seeded mirrors match, so each test below introduces exactly one disagreement.
update auth.users u set raw_user_meta_data = coalesce(u.raw_user_meta_data, '{}') || jsonb_build_object('full_name', p.full_name)
from public.profiles p where p.id = u.id;

select pg_temp.act_as(:'tech');
select is((select count(*) from public.admin_identity_drift())::int, 0, 'A non-admin cannot read identity drift');
select is((select count(*) from public.admin_list_users(:'site'))::int, 0, 'A non-admin cannot list users');
reset role;

select pg_temp.act_as(:'boss');
select is((select count(*) from public.admin_identity_drift() where kind <> 'no_membership')::int, 0,
  'With matching mirrors there is no drift');
select ok(pg_temp.drift('no_membership', :'loner'), 'An account on no site is reported');
select ok(exists (select 1 from public.admin_list_users(:'site') where user_id = :'loner' and role is null),
  'The platform administrator sees accounts on no site in the user list');
reset role;

-- A name changed in AquaSentinel but not yet mirrored to Supabase Auth
update public.profiles set full_name = 'Nicholas Kioko' where id = :'tech';
select pg_temp.act_as(:'boss');
select ok(pg_temp.drift('name_mismatch', :'tech'), 'A name changed only in the profile is reported as drift');
reset role;

-- A suspension not yet mirrored as a ban
update public.profiles set account_status = 'suspended' where id = :'tech';
select pg_temp.act_as(:'boss');
select ok(pg_temp.drift('ban_mismatch', :'tech'), 'A suspended account that is not banned is reported');
reset role;
update auth.users set banned_until = now() + interval '100 years' where id = :'tech';
select pg_temp.act_as(:'boss');
select ok(not pg_temp.drift('ban_mismatch', :'tech'), 'Once banned, the suspension is consistent');
reset role;

-- A verified Supabase Auth phone the profile does not hold
update auth.users set phone = '254700000901', phone_confirmed_at = now() where id = :'boss';
update public.profiles set phone_e164 = null where id = :'boss';
select pg_temp.act_as(:'boss');
select ok(pg_temp.drift('phone_mismatch', :'boss'), 'A phone verified in Supabase Auth but missing on the profile is reported');
reset role;

-- Every sign-in account has a profile
select is((select count(*) from auth.users u where not exists (select 1 from public.profiles p where p.id = u.id))::int, 0,
  'Every Supabase Auth account has exactly one profile (same UUID)');

select * from finish();
rollback;
