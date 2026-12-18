-- Database tests (pgTAP): suspected leaks, pump control requests confirmed by a local controller, incident evidence and
-- the incident page read (incident_detail) with county privacy and organisation isolation.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(25);

\set site '5a1e0000-0000-4000-8000-000000000001'
\set op '5a1e0000-0000-4000-8000-0000000000a1'
\set committee '5a1e0000-0000-4000-8000-0000000000a3'
\set other '00000000-0000-4000-8000-0000000000e1'
\set boss '00000000-0000-4000-8000-0000000000fd'
\set county_admin '00000000-0000-4000-8000-0000000000d1'
\set company_admin '00000000-0000-4000-8000-0000000000d2'
\set company '00000000-0000-4000-8000-0000000000f2'

create function pg_temp.act_as(p_user uuid, p_signed_in_seconds_ago integer default 60) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'amr', json_build_array(json_build_object('method', 'otp',
      'timestamp', extract(epoch from now())::bigint - p_signed_in_seconds_ago)))::text, true);
  set local role authenticated;
$$;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email, '',
  json_build_object('full_name', u.name)::jsonb, now(), now()
from (values (:'boss'::uuid, 'boss@example.com', 'Platform Admin'),
             (:'county_admin'::uuid, 'county@example.com', 'County Admin'),
             (:'company_admin'::uuid, 'company@example.com', 'Company Admin')) as u(id, email, name);
select public._grant_platform_owner(:'boss');
insert into public.sites (id, name, location) values (:'other', 'Kitui Road Water Point', 'Kitui Road');
insert into public.organisations (id, kind, name) values (:'company', 'company', 'Test Water Company');
insert into public.organisation_sites (organisation_id, site_id) values (:'company', :'other');
insert into public.organisation_members (organisation_id, user_id) values
  ((select id from public.organisations where name = 'Makueni County'), :'county_admin'), (:'company', :'company_admin');

\set leak '(select i.id from public.incidents i join public.alert_rules r on r.id = i.rule_id where r.condition = ''flow_imbalance'' order by i.detected_at desc limit 1)'
\set ref '(select reference from public.incidents i join public.alert_rules r on r.id = i.rule_id where r.condition = ''flow_imbalance'' order by i.detected_at desc limit 1)'

-- 1. Detection and the protective request ----------------------------------------------------------------------------
select ok(exists (select 1 from public.alert_rules where site_id = :'site' and condition = 'flow_imbalance' and asset_id is not null),
  'The demonstration site has a leak rule tied to its rising main');
reset role;
select pg_temp.act_as(:'boss');
select is(public.demo_simulate(:'site', 'pipeline_leak')->>'ok', 'true', 'The pipeline leak scenario runs on the simulated site');
reset role;
select ok((select asset_id is not null and status = 'open' from public.incidents where id = :leak),
  'A suspected leak opens an incident on the affected asset');
select is((select action || '/' || origin || '/' || status || '/' || controller from public.control_requests where incident_id = :leak),
  'stop_pump/protective/awaiting_controller/simulated', 'The leak asks the local controller to stop the pump (a request, not a switch)');
select ok(exists (select 1 from public.notifications where incident_id = :leak), 'The responsible people are notified');

-- 2. Safety checks and permissions ------------------------------------------------------------------------------------
reset role;
select pg_temp.act_as(:'boss');
select is(public.control_request(:'site', :leak, 'start_pump', 'Restart'), 'unsafe_leak_suspected',
  'The pump cannot be restarted into an unrepaired leak');
select is(public.control_request(:'site', :leak, 'stop_pump', 'Stop'), 'already_requested', 'A request already waiting is not repeated');
select is(public.control_request(:'site', :leak, 'stop_pump', ''), 'reason_required', 'A manual request needs a reason');
reset role;
select pg_temp.act_as(:'boss', 3600);
select is(public.control_request(:'site', :leak, 'stop_pump', 'Stop'), 'reauth_required', 'A manual request needs a recent code');
reset role;
select pg_temp.act_as(:'county_admin');
select is(public.control_request(:'site', :leak, 'stop_pump', 'Stop'), 'not_authorised', 'County oversight cannot request pump changes');
reset role;
select pg_temp.act_as(:'committee');
select is(public.control_request(:'site', :leak, 'stop_pump', 'Stop'), 'not_authorised', 'The committee role cannot request pump changes');
reset role;

-- 3. The simulated controller confirms; the incident stays open while the pump is off ---------------------------------
update public.control_requests set requested_at = now() - interval '1 minute' where incident_id = :leak;
select public._control_controller_tick();
select is((select status::text from public.control_requests where incident_id = :leak), 'confirmed', 'The simulated controller confirms');
select is((select value from public.readings where site_id = :'site' and metric = 'pump_running' order by measured_at desc, id desc limit 1),
  0::double precision, 'The simulated pump is off after the confirmation');
select isnt((select status::text from public.incidents where id = :leak), 'recovered', 'A stopped pump is not a repaired pipe');
select ok(exists (select 1 from public.audit_log where entity_id = :leak and action = 'control_confirmed'), 'The confirmation is audited');

-- 4. Evidence ---------------------------------------------------------------------------------------------------------
reset role;
select pg_temp.act_as(:'boss');
select is(public.incident_evidence_add(:leak, 'not-a-site/x.jpg', null), 'invalid_path', 'Photos must sit under the incident''s own folder');
select is(public.incident_evidence_add(:leak, :'site' || '/' || :leak || '/missing.jpg', null), 'not_uploaded',
  'A photo is recorded only after it is uploaded');
reset role;
select pg_temp.act_as(:'county_admin');
select is(public.incident_evidence_add(:leak, :'site' || '/' || :leak || '/x.jpg', null), 'not_authorised', 'County oversight cannot add photos');

-- 5. The incident page read: county privacy and organisation isolation -------------------------------------------------
select is(public.incident_detail(:ref)->>'personal', 'false', 'County oversight reads the incident without personal data');
select ok(public.incident_detail(:ref)->'notifications' = 'null'::jsonb and public.incident_detail(:ref)->'evidence' = '[]'::jsonb,
  'County oversight sees no messages or photos');
reset role;
select pg_temp.act_as(:'company_admin');
select is(public.incident_detail(:ref)->>'error', 'not_found', 'A company not linked to the water system cannot open its incident');

-- 6. SMS: STOP PUMP needs YES, staff only ----------------------------------------------------------------------------
reset role;
select is(public._handle_reply(:'committee', null, :'site', :leak, 'STOP PUMP', 'sms', true)->>'result', 'not_authorised',
  'The committee cannot request a pump stop by SMS');

-- 7. Repair recorded, restart confirmed, water restored --------------------------------------------------------------
reset role;
select pg_temp.act_as(:'boss');
select is(public.incident_record_work(:leak, 'Burst joint', 'confirmed', 'Joint replaced', null), 'ok', 'The repair is recorded');
select is(public.control_request(:'site', :leak, 'start_pump', 'Joint replaced and checked'), 'ok',
  'After a recorded repair the restart can be requested');
reset role;
update public.control_requests set requested_at = now() - interval '1 minute' where incident_id = :leak and action = 'start_pump';
select public._control_controller_tick();
select is((select status::text || ' ' || outcome::text from public.incidents where id = :leak), 'closed fault_repaired',
  'Water reaching storage again with the pump running verifies recovery and closes the repaired leak');

select * from finish();
rollback;
