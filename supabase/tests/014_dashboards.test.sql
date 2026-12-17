-- Database tests (pgTAP): administrator dashboards (dashboard_summary scope and privacy) and recorded locations.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(21);

\set site '5a1e0000-0000-4000-8000-000000000001'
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
  ((select id from public.organisations where name = 'Makueni County'), :'county_admin'),
  (:'company', :'company_admin');

-- 1. Who may open which scope ----------------------------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.dashboard_summary(uuid, uuid, integer)', 'execute'),
  'Visitors who are not signed in cannot read a dashboard');

select pg_temp.act_as(:'county_admin');
select is(public.dashboard_summary()->>'error', 'not_authorised', 'Only the Super administrator sees the platform');
select is(public.dashboard_summary(:'company')->>'error', 'not_authorised', 'A county administrator cannot open a company');
select is(public.dashboard_summary(null, :'other')->>'error', 'not_authorised',
  'A county administrator cannot open a water system that is not linked to the county');
select is(jsonb_array_length(public.dashboard_summary((select id from public.organisations where name = 'Makueni County'))->'systems'), 1,
  'A county administrator sees the county''s linked water systems');

-- 2. County oversight never carries personal data ---------------------------------------------------------------------
select is(public.dashboard_summary((select id from public.organisations where name = 'Makueni County'))->'communications', 'null'::jsonb,
  'County oversight has no message figures');
select is(public.dashboard_summary((select id from public.organisations where name = 'Makueni County'))->'scope'->>'personal', 'false',
  'County oversight is marked non-personal');
select ok(not exists (select 1 from jsonb_array_elements(
    public.dashboard_summary((select id from public.organisations where name = 'Makueni County'))->'activity') a
  where a->>'actor' is not null), 'County oversight activity names nobody');
select is(public.dashboard_summary(null, :'site')->'scope'->>'kind', 'county',
  'A county administrator opens a linked water system as oversight');
select ok(not exists (select 1 from jsonb_array_elements(public.dashboard_summary(null, :'site')->'incidents'->'list') i
  where i->>'assignee' is not null), 'Oversight of one water system names no technician');
reset role;

-- 3. Water company: only its linked systems ---------------------------------------------------------------------------
select pg_temp.act_as(:'company_admin');
select is((select jsonb_agg(s->>'site_id') from jsonb_array_elements(public.dashboard_summary(:'company')->'systems') s),
  jsonb_build_array(:'other'), 'A company sees only its own water system');
select is(public.dashboard_summary(null, :'site')->>'error', 'not_authorised', 'A company cannot open another water system');
select isnt(public.dashboard_summary(:'company')->'communications', 'null'::jsonb, 'A company sees its message figures');
reset role;

-- 4. Super administrator -----------------------------------------------------------------------------------------------
select pg_temp.act_as(:'boss');
select is(jsonb_array_length(public.dashboard_summary()->'systems'), (select count(*)::int from public.sites),
  'The Super administrator sees every water system');
select ok(public.dashboard_summary()->'platform' is not null and public.dashboard_summary()->'platform' <> 'null'::jsonb,
  'The platform console carries organisation and user counts');

-- 5. A fault that came back on the same incident counts as a repeat (fault_recurrence_alerts) ------------------------
reset role;
insert into public.incidents (id, reference, site_id, rule_id, title, severity, detected_at)
select '00000000-0000-4000-8000-0000000000a9', 'AS-TEST-9', :'site', r.id, 'Pump running, no water flowing', 'needs_attention', now() - interval '2 hours'
from public.alert_rules r where r.site_id = :'site' limit 1;
insert into public.audit_log (channel, site_id, entity, entity_id, action, details)
values ('system', :'site', 'incident', '00000000-0000-4000-8000-0000000000a9', 'recurred', '{}');
select pg_temp.act_as(:'boss');
select is((select (r->>'times')::int from jsonb_array_elements(public.dashboard_summary(null, :'site')->'repeated') r
           where r->>'reference' = 'AS-TEST-9'), 2, 'A fault that came back is counted as happening twice');

-- 6. Recorded locations: Super administrator, recent code, a stated source, audited -----------------------------------
select is(public.admin_site_location_set(:'other', -1.5, 37.9, null), 'source_required', 'A location needs its source');
select is(public.admin_site_location_set(:'other', 95, 37.9, 'GPS'), 'invalid_location', 'Impossible coordinates are refused');
select is(public.admin_site_location_set(:'other', -1.5, 37.9, 'GPS reading at the intake'), 'ok', 'The Super administrator records a location');
select ok(exists (select 1 from public.audit_log where action = 'site_location_set' and site_id = :'other'), 'Recording a location is audited');
reset role;
select pg_temp.act_as(:'boss', 3600);
select is(public.admin_site_location_set(:'other', null, null, null), 'reauth_required', 'Changing a location needs a recent code');
reset role;

select * from finish();
rollback;
