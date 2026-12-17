-- Database tests (pgTAP): maintenance planning and assignment, technician progress, county oversight without names or
-- actions, asset editing with the recent-code check, and isolation from unlinked organisations.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(12);

\set site '5a1e0000-0000-4000-8000-000000000001'
\set op '5a1e0000-0000-4000-8000-0000000000a1'
\set tech '5a1e0000-0000-4000-8000-0000000000a2'
\set other '00000000-0000-4000-8000-0000000000e1'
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
from (values (:'county_admin'::uuid, 'county.ops@example.com', 'County Admin'),
             (:'company_admin'::uuid, 'company.ops@example.com', 'Company Admin')) as u(id, email, name);
insert into public.sites (id, name, location) values (:'other', 'Kitui Road Water Point', 'Kitui Road');
insert into public.organisations (id, kind, name) values (:'company', 'company', 'Ops Test Water Company');
insert into public.organisation_sites (organisation_id, site_id) values (:'company', :'other');
insert into public.organisation_members (organisation_id, user_id) values
  ((select id from public.organisations where name = 'Makueni County'), :'county_admin'), (:'company', :'company_admin');

-- Operator plans a job and assigns the technician: saved, audited, technician notified.
select pg_temp.act_as(:'op');
select is((public.maintenance_save(null, :'site', null, 'Valve check', 'inspection', current_date + 1, :'tech', null) ->> 'result'), 'ok', 'an operator plans and assigns maintenance');
reset role;
select is((select status from public.maintenance_tasks where title = 'Valve check'), 'scheduled', 'an assigned job is scheduled');
select ok(exists (select 1 from public.notifications where event_type = 'maintenance_assigned' and recipient_profile_id = :'tech'), 'the technician is notified');
select ok(exists (select 1 from public.audit_log where action = 'maintenance_planned'), 'planning is audited');

-- Technician starts and completes their own job; cannot plan.
select pg_temp.act_as(:'tech');
select is(public.maintenance_set_status((select id from public.maintenance_tasks where title = 'Valve check'), 'in_progress'), 'ok', 'the technician starts their job');
select is((public.maintenance_save(null, :'site', null, 'Own plan', 'inspection', current_date, null, null) ->> 'result'), 'not_authorised', 'a technician cannot plan work');
select is(public.maintenance_set_status((select id from public.maintenance_tasks where title = 'Valve check'), 'done'), 'ok', 'the technician completes their job');
reset role;

-- County oversight: reads the board without names, cannot act.
select pg_temp.act_as(:'county_admin');
select ok(jsonb_array_length(public.maintenance_board(array[:'site'::uuid]) -> 'tasks') > 0, 'county oversight reads the maintenance board');
select ok(not exists (select 1 from jsonb_array_elements(public.maintenance_board(array[:'site'::uuid]) -> 'tasks') t where t ->> 'technician' is not null), 'county oversight sees no technician names');
select is((public.maintenance_save(null, :'site', null, 'County plan', 'inspection', current_date, null, null) ->> 'result'), 'not_authorised', 'county oversight cannot plan work');
reset role;

-- Unlinked company sees nothing of the Ngomano system; asset edits need a recent code.
select pg_temp.act_as(:'company_admin');
select is(jsonb_array_length(public.maintenance_board(array[:'site'::uuid]) -> 'tasks'), 0, 'an unlinked company sees no maintenance');
reset role;
select pg_temp.act_as(:'op', 3600);
select is((public.asset_save(null, :'site', 'storage_tank', 'Kiosk tank', null, null, false, null) ->> 'result'), 'reauth_required', 'asset edits need a recent code');
reset role;

select * from finish();
rollback;
