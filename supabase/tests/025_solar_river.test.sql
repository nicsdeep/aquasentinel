-- Database tests (pgTAP): a solar failure and a low river raise incidents on the demonstration water system
-- (18 Dec 2026), the people running the demo are told, recovery is recorded, and normal running (night included) is never mistaken for a fault.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(10);

\set site '5a1e0000-0000-4000-8000-000000000001'
\set committee '5a1e0000-0000-4000-8000-0000000000a3'
\set tech '5a1e0000-0000-4000-8000-0000000000a2'

-- An administrator of the demonstration site (the person running the demo).
insert into auth.users (id, email, aud, role) values ('00000000-0000-4000-8000-0000000000d1', 'demo-admin@example.test', 'authenticated', 'authenticated');
insert into public.profiles (id, full_name) values ('00000000-0000-4000-8000-0000000000d1', 'Demo Admin') on conflict (id) do update set full_name = excluded.full_name;
insert into public.site_members (site_id, user_id, role) values (:'site', '00000000-0000-4000-8000-0000000000d1', 'admin');

create function pg_temp.act_as(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;
create function pg_temp.latest(p_metric text) returns double precision language sql as $$
  select r.value from public.readings r join public.devices d on d.id = r.device_id
   where d.site_id = '5a1e0000-0000-4000-8000-000000000001' and d.is_simulated and r.metric::text = p_metric
   order by r.measured_at desc, r.id desc limit 1;
$$;

-- A normal reading (day or night) never looks like a solar failure or a low river.
select public._simulate_step(d.id, now()) from public.devices d where d.site_id = :'site' and d.is_simulated;
select ok(pg_temp.latest('battery_voltage') >= 23 and pg_temp.latest('source_level') >= 20,
  'in normal running the battery and the river stay above the alert thresholds');

select pg_temp.act_as('00000000-0000-4000-8000-0000000000d1');
select is(public.demo_simulate(:'site', 'solar_fault') ->> 'ok', 'true', 'an administrator simulates a solar failure');
reset role;
select ok(pg_temp.latest('solar_power') = 0 and pg_temp.latest('battery_voltage') < 23 and pg_temp.latest('pump_running') = 0,
  'no solar power, the battery runs down and the pump stops');
select ok(exists (select 1 from public.incidents i join public.alert_rules r on r.id = i.rule_id
  where i.site_id = :'site' and r.name = 'Solar power failure' and i.status = 'open'), 'a solar failure opens an incident');
select ok(exists (select 1 from public.notifications n join public.incidents i on i.id = n.incident_id
  join public.alert_rules r on r.id = i.rule_id where r.name = 'Solar power failure'
  and n.recipient_profile_id = '00000000-0000-4000-8000-0000000000d1'), 'the administrator running the demo is told');

select pg_temp.act_as(:'committee');
select is(public.demo_simulate(:'site', 'source_low') ->> 'ok', 'true', 'a committee member simulates a low river');
reset role;
select ok(exists (select 1 from public.incidents i join public.alert_rules r on r.id = i.rule_id
  where i.site_id = :'site' and r.name = 'River too low at the intake' and i.status = 'open'), 'a low river opens an incident');
select ok(exists (select 1 from public.notifications n join public.incidents i on i.id = n.incident_id
  join public.alert_rules r on r.id = i.rule_id where r.name = 'River too low at the intake'
  and n.recipient_profile_id = :'committee'), 'the water committee is told about the low river');

-- Restoring: the battery charges and the river is back, so both incidents record the recovery and close.
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d1');
select public.demo_simulate(:'site', 'recovery');
reset role;
select is((select count(*)::int from public.incidents i join public.alert_rules r on r.id = i.rule_id
  where i.site_id = :'site' and r.name in ('Solar power failure', 'River too low at the intake') and i.status = 'closed' and i.recovered_at is not null),
  2, 'both incidents record the recovery and close automatically');

select pg_temp.act_as(:'tech');
select is(public.demo_simulate(:'site', 'solar_fault') ->> 'error', 'not_authorised', 'a technician cannot drive the demonstration');
reset role;

select * from finish();
rollback;
