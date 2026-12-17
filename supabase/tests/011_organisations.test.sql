-- Database tests (pgTAP): four administrator categories, organisation scope, isolation and View as.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(24);

\set site '5a1e0000-0000-4000-8000-000000000001'
\set other '00000000-0000-4000-8000-0000000000e1'
\set boss '00000000-0000-4000-8000-0000000000fd'
\set county_admin '00000000-0000-4000-8000-0000000000d1'
\set company_admin '00000000-0000-4000-8000-0000000000d2'
\set committee_admin '00000000-0000-4000-8000-0000000000d3'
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
             (:'company_admin'::uuid, 'company@example.com', 'Company Admin'),
             (:'committee_admin'::uuid, 'committee@example.com', 'Committee Admin')) as u(id, email, name);
select public._grant_platform_owner(:'boss');

insert into public.sites (id, name, location) values (:'other', 'Kitui Road Water Point', 'Kitui Road');
insert into public.organisations (id, kind, name) values (:'company', 'company', 'Test Water Company');
insert into public.organisation_sites (organisation_id, site_id) values (:'company', :'other');
insert into public.organisation_members (organisation_id, user_id) values
  ((select id from public.organisations where name = 'Makueni County'), :'county_admin'),
  (:'company', :'company_admin'),
  ((select id from public.organisations where name = 'Ngomano Water Committee'), :'committee_admin');
insert into public.community_contacts (site_id, full_name, phone_e164, locale, consent_source)
values (:'site', 'Kioko household', '+254711000001', 'en', 'Signed form');
insert into public.sms_messages (site_id, direction, phone_masked, body, status)
values (:'site', 'outbound', '+2547•••001', 'Test', 'sent');

-- 1. Demo seed --------------------------------------------------------------------------------------------------------
select is((select count(*)::int from public.organisations where is_simulated), 2,
  'The demo environment has a simulated county and committee, and no invented water company');

-- 2. County administrator: read-only oversight of linked systems -----------------------------------------------------
select pg_temp.act_as(:'county_admin');
select is(public.site_access(:'site'), 'county', 'A county administrator oversees a linked system');
select is(public.site_access(:'other'), null, 'A county administrator gets nothing for a system not linked to the county');
select is((select count(*)::int from public.sites), 1, 'A county administrator sees only linked water systems');
select ok((select count(*) from public.readings) > 0, 'A county administrator reads the linked system''s readings');
select is((select count(*)::int from public.community_contacts), 0, 'A county administrator never sees community contacts');
select is((select count(*)::int from public.sms_messages), 0, 'A county administrator never sees SMS');
select is((select count(*)::int from public.audit_log), 0, 'A county administrator does not read the activity history');
select is((select count(*)::int from public.admin_scopes()), 1, 'A county administrator acts only as their own county');
select is(public.admin_view_as((select id from public.organisations where name = 'Test Water Company')), 'not_authorised',
  'Only the Super administrator can View as');
reset role;

-- 3. Water company administrator: only the company's systems -----------------------------------------------------------
select pg_temp.act_as(:'company_admin');
select is(public.site_access(:'other'), 'company', 'A company administrator runs its linked system');
select is((select array_agg(id) from public.sites), array[:'other'::uuid], 'A company administrator sees only its own systems');
select is((select count(*)::int from public.scope_sites(:'company')), 1, 'Scope lists the company''s systems');
select is((select count(*)::int from public.scope_sites(null)), 0, 'The platform scope is for the Super administrator only');
select is((select count(*)::int from public.organisations), 1, 'A company administrator does not see other organisations');
reset role;

-- 4. Committee administrator ------------------------------------------------------------------------------------------
select pg_temp.act_as(:'committee_admin');
select is(public.site_access(:'site'), 'committee', 'A committee administrator runs its community system');
select ok((select count(*) from public.audit_log where site_id = :'site') > 0, 'A committee administrator reads its system''s activity');
reset role;

-- A site member with the role "committee" is not an organisation: no oversight of other water systems.
select pg_temp.act_as((select id from auth.users where email = 'committee.demo@example.com'));
select is((select count(*)::int from public.sites where id = :'other'), 0, 'A site role never reads as organisation oversight');
reset role;

-- 5. Super administrator: View as, management, audit ------------------------------------------------------------------
select pg_temp.act_as(:'boss');
select is(public.site_access(:'other'), 'platform', 'The Super administrator sees the whole platform');
select is((select count(*)::int from public.sites where id = :'other'), 1,
  'The Super administrator reads a water system without being a member of it');
select is(public.admin_view_as(:'company'), 'ok', 'The Super administrator can View as an organisation');
select is(public.admin_org_link_site(:'company', :'other', false), 'ok', 'Unlinking ends the link (no delete)');
reset role;
select is((select count(*)::int from public.audit_log where action in ('view_as_started', 'organisation_site_unlinked')), 2,
  'View as and unlinking are audited');
select pg_temp.act_as(:'company_admin');
select is((select count(*)::int from public.sites), 0, 'An ended link removes the company''s access at once');
reset role;

select * from finish();
rollback;
