-- Database tests (pgTAP): security hardening from the 14 Dec 2026 audit.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(13);

\set site '5a1e0000-0000-4000-8000-000000000001'
\set op '5a1e0000-0000-4000-8000-0000000000a1'
\set key 'hardening-device-key-0123456789abcdef0123'

create function pg_temp.act_as(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;

-- 1. Sign-up metadata cannot set the SMS identity or the demo flag ------------------------------------------------
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-0000000000e1', 'authenticated',
  'authenticated', 'spoof@example.com', '',
  '{"full_name": "Spoof", "phone_e164": "+254700111222", "is_demo": true, "locale": "xx"}', now(), now());
select is((select phone_e164 from public.profiles where id = '00000000-0000-4000-8000-0000000000e1'), null,
  'A phone number in sign-up metadata is ignored');
select is((select is_demo from public.profiles where id = '00000000-0000-4000-8000-0000000000e1'), false,
  'The demo flag in sign-up metadata is ignored');
select is((select locale from public.profiles where id = '00000000-0000-4000-8000-0000000000e1'), 'en',
  'An unknown locale falls back to English');

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-0000000000e2', 'authenticated',
  'authenticated', 'trusted@example.com', '', '{"phone_e164": "+254700333444"}', '{"full_name": "Trusted"}', now(), now());
select is((select phone_e164 from public.profiles where id = '00000000-0000-4000-8000-0000000000e2'), '+254700333444',
  'A phone number set by the server (app metadata) is kept');

-- 2. On-screen SMS replies only act on simulated-site incidents ---------------------------------------------------
insert into public.sites (id, name, location) values ('00000000-0000-4000-8000-00000000f0e1', 'Real site', 'Test');
insert into public.site_members (site_id, user_id, role) values ('00000000-0000-4000-8000-00000000f0e1', :'op', 'operator');
insert into public.alert_rules (id, site_id, name, name_sw, explanation, metric, condition, threshold, sustain_minutes,
  severity, suspected_cause, recommended_action, problem_reference)
values ('00000000-0000-4000-8000-00000000a0e1', '00000000-0000-4000-8000-00000000f0e1', 'No flow', 'Hakuna maji', 'x',
  'flow_rate', 'pump_on_no_flow', 0.5, 10, 'warning', 'x', 'x', 'test');
insert into public.incidents (id, reference, site_id, rule_id, title, severity, status, detected_at)
values ('00000000-0000-4000-8000-0000000010e1', 'HARDEN-1', '00000000-0000-4000-8000-00000000f0e1',
  '00000000-0000-4000-8000-00000000a0e1', 'Real incident', 'warning', 'open', now());
insert into public.sms_messages (site_id, incident_id, profile_id, direction, phone_masked, body, status, is_simulated)
values ('00000000-0000-4000-8000-00000000f0e1', '00000000-0000-4000-8000-0000000010e1', :'op', 'outbound', '+254•••', 'x',
  'queued', false);
select pg_temp.act_as(:'op');
select is(public.sms_simulate_reply('1') ->> 'error', 'simulation_only_on_simulated_sites',
  'A demo SMS reply cannot act on a real site''s incident');
reset role;
select is((select status::text from public.incidents where id = '00000000-0000-4000-8000-0000000010e1'), 'open',
  'The real incident is unchanged');

-- 3. The device rate limit counts every call, including duplicates -------------------------------------------------
insert into public.devices (id, site_id, name, key_hash, key_hint)
values ('00000000-0000-4000-8000-00000000d0e1', '00000000-0000-4000-8000-00000000f0e1', 'Rate test unit',
  encode(extensions.digest(:'key', 'sha256'), 'hex'), 'rate');
select public.ingest_readings(:'key', 1, now(), '[{"metric":"flow_rate","value":2}]'::jsonb)
  from generate_series(1, 30);
select is(public.ingest_readings(:'key', 1, now(), '[{"metric":"flow_rate","value":2}]'::jsonb) ->> 'error',
  'rate_limited', 'The 31st call in a minute is refused even when every call is a duplicate');
select is((select count(*) from public.readings where device_id = '00000000-0000-4000-8000-00000000d0e1')::int, 1,
  'Duplicates are still stored only once');
update public.devices set rate_window_started_at = now() - interval '2 minutes'
  where id = '00000000-0000-4000-8000-00000000d0e1';
select is(public.ingest_readings(:'key', 2, now(), '[{"metric":"flow_rate","value":3}]'::jsonb) ->> 'ok', 'true',
  'A new window accepts readings again');

-- 4. The audit log is append-only --------------------------------------------------------------------------------
select throws_ok($$ update public.audit_log set action = 'changed' where id = (select max(id) from public.audit_log) $$,
  '42501', null, 'Audit entries cannot be edited');
select throws_ok($$ delete from public.audit_log where id = (select max(id) from public.audit_log) $$,
  '42501', null, 'Audit entries cannot be deleted outside a retention run');
select lives_ok($$ update public.audit_log set actor_id = null
  where id = (select max(id) from public.audit_log where actor_id is not null) $$,
  'Removing a person still anonymises their audit entries (on delete set null)');

-- 5. New functions are not executable by signed-in users by default ----------------------------------------------
create function public.zz_default_privilege_probe() returns int language sql as $$ select 1 $$;
select is(has_function_privilege('authenticated', 'public.zz_default_privilege_probe()', 'execute'), false,
  'A new function needs an explicit grant before signed-in users can run it');

select * from finish();
rollback;
