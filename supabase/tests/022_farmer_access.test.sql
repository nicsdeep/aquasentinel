-- Database tests (pgTAP): farmer (customer) accounts see only their own water; a full tank asks the controller to stop
-- the pump and tells the farmer once it confirms; never a restart after a person's stop; repair recorded alerts staff.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(17);

\set site '5a1e0000-0000-4000-8000-000000000001'
\set op '5a1e0000-0000-4000-8000-0000000000a1'

-- A farmer account (no site role) linked to one demonstration farm.
insert into auth.users (id, email, aud, role) values ('00000000-0000-4000-8000-0000000000f1', 'farmer@example.test', 'authenticated', 'authenticated');
insert into public.profiles (id, full_name) values ('00000000-0000-4000-8000-0000000000f1', 'Test Farmer') on conflict (id) do update set full_name = excluded.full_name;
update public.customers set profile_id = '00000000-0000-4000-8000-0000000000f1'
  where id = (select id from public.customers where kind = 'farm' order by account_no limit 1);
create temp table farm as select id, (select o.id from public.customers o where o.profile_id is null limit 1) as other
  from public.customers where profile_id = '00000000-0000-4000-8000-0000000000f1';
grant select on farm to authenticated;

create function pg_temp.act_as(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;

select pg_temp.act_as('00000000-0000-4000-8000-0000000000f1');
select is((select count(*)::int from public.customers), 1, 'a farmer reads only their own customer record');
select ok((select count(*) from public.bills) = (select count(*) from public.bills where customer_id = (select id from farm)), 'a farmer reads only their own bills');
select is((select count(*)::int from public.site_members), 0, 'a farmer reads no staff list');
select is((select count(*)::int from public.audit_log), 0, 'a farmer reads no audit log');
select ok((select count(*) from public.readings) > 0, 'a farmer reads their water system''s readings');
select is(public.farmer_home(null, 7) -> 'customer' ->> 'id', (select id::text from farm), 'farmer_home returns the farmer''s own account');
select is(public.farmer_home((select other from farm), 7), null, 'farmer_home refuses another customer''s account');
select is(public.admin_customer_link((select id from farm), null), 'not_authorised', 'a farmer cannot change account links');
reset role;

-- Tank full: the guard asks the (simulated) controller to stop the pump.
select public._ingest(d.id, d.last_seq + 1, now(), jsonb_build_array(jsonb_build_object('metric', 'pump_running', 'value', 1),
  jsonb_build_object('metric', 'flow_rate', 'value', 12.4), jsonb_build_object('metric', 'tank_level', 'value', 96)), 'simulated')
  from public.devices d where d.site_id = :'site' and d.is_simulated;
select is((select origin || ':' || action::text || ':' || status::text from public.control_requests order by requested_at desc limit 1),
  'automatic:stop_pump:awaiting_controller', 'a full tank requests an automatic pump stop');
-- A leak's protective stop joins the waiting full-tank stop (one request, now the incident's).
insert into public.incidents (reference, site_id, rule_id, status, severity, title, detected_at)
  select 'AS-T022L', :'site', id, 'open', 'needs_attention', 'Suspected pipeline leak', now() from public.alert_rules where site_id = :'site' and condition = 'flow_imbalance' limit 1;
select public._control_request(:'site', (select id from public.incidents where reference = 'AS-T022L'), 'stop_pump', 'protective', 'system', null, 'Leak')->>'result' as adopt \gset
select is(:'adopt' || ':' || (select count(*)::int from public.control_requests where status = 'awaiting_controller')
  || ':' || (select origin from public.control_requests where incident_id = (select id from public.incidents where reference = 'AS-T022L')),
  'ok:1:protective', 'a leak''s protective stop adopts the waiting full-tank stop');
update public.control_requests set origin = 'automatic', incident_id = null where status = 'awaiting_controller';
update public.incidents set action_taken = 'Joint replaced' where reference = 'AS-T022L';
update public.control_requests set requested_at = now() - interval '30 seconds';
select public._control_controller_tick();
select is((select count(*)::int from public.notifications where event_type = 'pump_auto_stopped' and audience = 'customer'
  and recipient_profile_id = '00000000-0000-4000-8000-0000000000f1'), 1, 'the farmer is told once the controller confirms');
select ok((select 'sms' = any (channels) from public.notifications where event_type = 'pump_auto_stopped' limit 1), 'the farmer''s notice goes by SMS too');

-- Low tank after the automatic stop: an automatic restart request.
select public._ingest(d.id, d.last_seq + 1, now() + interval '1 minute', jsonb_build_array(jsonb_build_object('metric', 'pump_running', 'value', 0),
  jsonb_build_object('metric', 'tank_level', 'value', 38)), 'simulated')
  from public.devices d where d.site_id = :'site' and d.is_simulated;
select is((select action::text from public.control_requests where status = 'awaiting_controller' and origin = 'automatic'), 'start_pump',
  'a low tank after a full-tank stop requests an automatic restart');

-- After a person's stop, a low tank never restarts the pump on its own.
update public.control_requests set status = 'expired' where status = 'awaiting_controller';
insert into public.control_requests (site_id, action, origin, channel, reason, status, confirmed_at, is_simulated, controller)
  values (:'site', 'stop_pump', 'manual', 'web', 'Stopped by the operator', 'confirmed', now() + interval '2 minutes', true, 'simulated');
select public._ingest(d.id, d.last_seq + 1, now() + interval '3 minutes', jsonb_build_array(jsonb_build_object('metric', 'tank_level', 'value', 35)), 'simulated')
  from public.devices d where d.site_id = :'site' and d.is_simulated;
select is((select count(*)::int from public.control_requests where status = 'awaiting_controller'), 0, 'a person''s stop is never undone automatically');

-- Real sites: no automatic control.
select is((select count(*)::int from public.sites where not is_simulated and auto_pump_control), 0, 'automatic pump control is off on real sites');

-- Repair recorded alerts administrators and the owner/operator.
insert into public.incidents (reference, site_id, rule_id, status, severity, title, detected_at)
  select 'AS-T022', :'site', id, 'assigned', 'needs_attention', 'Pump running but no water flowing', now() from public.alert_rules where site_id = :'site' limit 1;
update public.incidents set action_taken = 'Replaced the pump seal' where status = 'assigned' and title = 'Pump running but no water flowing';
select ok((select count(*) from public.notifications where event_type = 'repair_recorded') > 0, 'repair recorded alerts the people responsible');
select is((select count(*)::int from public.notifications where event_type = 'repair_recorded' and audience not in ('admin', 'operator', 'committee')), 0,
  'repair recorded goes to administrators and the owner/operator only');

select * from finish();
rollback;
