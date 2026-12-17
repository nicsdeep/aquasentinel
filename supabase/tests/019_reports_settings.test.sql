-- Database tests (pgTAP): consumption and incident reports by scope, alert thresholds (managers only, recent code,
-- audited) and the Security & audit overview (Super administrator only).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(10);

\set site '5a1e0000-0000-4000-8000-000000000001'
\set op '5a1e0000-0000-4000-8000-0000000000a1'
\set committee '5a1e0000-0000-4000-8000-0000000000a3'
\set county_admin '00000000-0000-4000-8000-0000000000d4'

create function pg_temp.act_as(p_user uuid, p_signed_in_seconds_ago integer default 60) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'amr', json_build_array(json_build_object('method', 'otp',
      'timestamp', extract(epoch from now())::bigint - p_signed_in_seconds_ago)))::text, true);
  set local role authenticated;
$$;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', :'county_admin', 'authenticated', 'authenticated', 'county.report@example.com', '',
  '{"full_name":"County Report Test"}', now(), now());
insert into public.organisation_members (organisation_id, user_id)
values ((select id from public.organisations where name = 'Makueni County'), :'county_admin');

-- Providers read metered consumption; county oversight does not, but reads incident figures.
select pg_temp.act_as(:'op');
select ok((public.consumption_report(array[:'site'::uuid], 7) ->> 'total_m3')::numeric > 0, 'a provider reads metered consumption');
select is(jsonb_array_length(public.consumption_report(array[:'site'::uuid], 7) -> 'series'), 7, 'one value per day of the period');
select is(public.security_overview(), null, 'the overview is for the Super administrator only');
select is(public.alert_rule_set((select id from public.alert_rules where site_id = :'site' and metric = 'tank_level'), 25, 15, true), 'not_authorised', 'an operator cannot change alert thresholds');
reset role;
select pg_temp.act_as(:'county_admin');
select is(public.consumption_report(array[:'site'::uuid], 7), null, 'county oversight reads no customer consumption');
select ok(public.incident_report(array[:'site'::uuid], 30) ? 'total', 'county oversight reads incident figures');
reset role;

-- The committee changes a threshold with a recent code; the change is audited with old and new values.
select pg_temp.act_as(:'committee', 3600);
select is(public.alert_rule_set((select id from public.alert_rules where site_id = :'site' and metric = 'tank_level'), 25, 15, true), 'reauth_required', 'threshold changes need a recent code');
reset role;
select pg_temp.act_as(:'committee');
select is(public.alert_rule_set((select id from public.alert_rules where site_id = :'site' and metric = 'tank_level'), 150, 15, true), 'invalid_threshold', 'storage thresholds stay within 0-100%');
select is(public.alert_rule_set((select id from public.alert_rules where site_id = :'site' and metric = 'tank_level'), 25, 15, true), 'ok', 'the committee changes the storage threshold');
reset role;
select ok(exists (select 1 from public.audit_log where action = 'alert_rule_updated' and (details -> 'to' ->> 'threshold')::numeric = 25
  and (details -> 'from' ->> 'threshold')::numeric = 20), 'the change is audited with old and new values');

select * from finish();
rollback;
