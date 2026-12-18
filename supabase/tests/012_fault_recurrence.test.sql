-- Database tests (pgTAP): a fault that comes back after flow was restored is alerted again, and so is each recovery
-- (owner's report, 17 Dec 2026: three pump faults on a "recovered" incident notified nobody). Since 18 Dec 2026 an
-- incident closes automatically once recovery is verified, so a fault that comes back opens a new incident.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(10);

\set site '5a1e0000-0000-4000-8000-000000000001'
\set com '5a1e0000-0000-4000-8000-0000000000a3'
\set boss '00000000-0000-4000-8000-0000000000fd'

create function pg_temp.act_as(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'amr', json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint - 60)))::text, true);
  set local role authenticated;
$$;

-- A real administrator (not a demo account) with a working number.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', :'boss', 'authenticated', 'authenticated', 'boss@example.com', '',
  '{"full_name": "Platform Admin"}', now(), now());
select public._grant_platform_owner(:'boss');
update public.profiles set phone_e164 = '+254722000001' where id = :'boss';

\set inc '(select id from public.incidents where site_id = ''5a1e0000-0000-4000-8000-000000000001'' and title = ''No water flow while the pump runs'' order by created_at, reference limit 1)'
\set boss_sms '(select count(*)::int from public.sms_messages where profile_id = ''00000000-0000-4000-8000-0000000000fd'' and channel = ''sms'' and status = ''queued'' and not is_simulated'

-- 1. First fault, then restored flow.
select pg_temp.act_as(:'com');
select public.demo_simulate(:'site', 'pump_fault');
select public.demo_simulate(:'site', 'recovery');
reset role;
select ok((select status = 'closed' and recovered_at is not null and closed_by is null and outcome = 'no_action_needed'
  from public.incidents where id = :inc), 'Restored flow verifies recovery and closes the incident automatically');
select is(:boss_sms and body like '%Status: Open%'), 1, 'The administrator got one real SMS for the fault');
select is(:boss_sms and body like '%Water is flowing again%'), 1, 'The administrator got one real SMS for the restored flow');

-- 2. The same fault comes back after the incident closed automatically.
select pg_temp.act_as(:'com');
select public.demo_simulate(:'site', 'pump_fault');
reset role;
select is((select count(*)::int from public.incidents where site_id = :'site' and title = 'No water flow while the pump runs'
  and status <> 'closed'), 1, 'One active incident for the rule');
select is((select count(*)::int from public.incidents where site_id = :'site' and title = 'No water flow while the pump runs'), 2,
  'The returning fault is a new incident (the first one was closed)');
select is((select status::text from public.incidents where id = :inc), 'closed', 'The first incident stays closed');
select ok(exists (select 1 from public.audit_log where entity_id = :inc and action = 'closed' and (details ->> 'automatic')::boolean),
  'The automatic close is audited');
select is(:boss_sms and body like '%Status: Open%'), 2, 'The administrator gets a new real SMS for the recurrence');

-- 3. Flow restored a second time.
select pg_temp.act_as(:'com');
select public.demo_simulate(:'site', 'recovery');
reset role;
select is(:boss_sms and body like '%Water is flowing again%'), 2, 'And a new real SMS for the second recovery');

-- 4. Repeating the same evaluation never sends anything twice.
select public._evaluate_rules(:'site');
select is((select count(*)::int from public.sms_messages where profile_id = :'boss' and channel = 'sms'), 4,
  'Re-evaluating the same readings sends nothing twice');

select * from finish();
rollback;
