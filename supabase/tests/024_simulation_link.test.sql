-- Database tests (pgTAP): the simulation page drives the demonstration water system (18 Dec 2026). A committee member
-- or administrator switches the simulated pump on or off; the state holds on later readings; a fault raises the
-- ordinary incident and tells every administrator, including the one who pressed the button; others cannot.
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

select pg_temp.act_as('00000000-0000-4000-8000-0000000000d1');
select is(public.demo_simulate(:'site', 'pump_on') ->> 'ok', 'true', 'an administrator switches the simulated pump on');
reset role;
select ok(pg_temp.latest('pump_running') = 1 and pg_temp.latest('flow_rate') > 5, 'the readings show the pump running with water flowing');
-- A later reading at night still has the pump running (it was switched on, not following the solar schedule).
select public._simulate_step(d.id, date_trunc('day', now()) + interval '1 day 2 hours') from public.devices d where d.site_id = :'site' and d.is_simulated;
select is(pg_temp.latest('pump_running'), 1::double precision, 'a pump switched on keeps running on later readings');

select pg_temp.act_as(:'committee');
select is(public.demo_simulate(:'site', 'pump_off') ->> 'ok', 'true', 'a committee member switches the simulated pump off');
reset role;
select ok(pg_temp.latest('pump_running') = 0 and pg_temp.latest('flow_rate') = 0, 'the readings show the pump stopped');

select pg_temp.act_as(:'tech');
select is(public.demo_simulate(:'site', 'pump_on') ->> 'error', 'not_authorised', 'a technician cannot drive the demonstration');
reset role;

-- A pump fault from the simulation page: the ordinary incident, and every administrator is told, the presser included.
select pg_temp.act_as('00000000-0000-4000-8000-0000000000d1');
select public.demo_simulate(:'site', 'pump_fault');
reset role;
select ok(exists (select 1 from public.incidents i join public.alert_rules r on r.id = i.rule_id
  where i.site_id = :'site' and r.condition = 'pump_on_no_flow' and i.status = 'open'), 'a pump fault opens an incident');
select ok(exists (select 1 from public.notifications where event_type = 'incident_detected'
  and recipient_profile_id = '00000000-0000-4000-8000-0000000000d1'), 'the administrator running the demo is notified');
select ok(exists (select 1 from public.notifications where event_type = 'incident_detected'
  and recipient_profile_id = :'committee'), 'the water committee is notified');
select is((select count(*)::int from public.audit_log where action = 'demonstration_input' and details ->> 'scenario' in ('pump_on', 'pump_off', 'pump_fault')),
  3, 'each demonstration input is audited');

select * from finish();
rollback;
