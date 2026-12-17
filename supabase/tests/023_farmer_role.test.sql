-- Database tests (pgTAP): the Farmer role (18 Dec 2026). A farmer member reads only their water system's status, never
-- staff, messages, contacts, customers or the audit log; gets the farmer dashboard; may request a pump stop (recent
-- code); hears customer notices with customer wording; appears in Users as Farmer; App access adds the Farmer role.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(17);

\set site '5a1e0000-0000-4000-8000-000000000001'
\set farmer '00000000-0000-4000-8000-0000000000f2'
\set owner '00000000-0000-4000-8000-0000000000f3'

insert into auth.users (id, email, aud, role) values
  (:'farmer', 'farmer.role@example.test', 'authenticated', 'authenticated'),
  (:'owner', 'owner.role@example.test', 'authenticated', 'authenticated');
insert into public.profiles (id, full_name) values (:'farmer', 'Role Farmer'), (:'owner', 'Owner Admin')
  on conflict (id) do update set full_name = excluded.full_name;
update public.profiles set is_platform_admin = true where id = :'owner';
insert into public.site_members (site_id, user_id, role) values (:'site', :'farmer', 'farmer');

create function pg_temp.act_as(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'amr', json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint)))::text, true);
  set local role authenticated;
$$;

select pg_temp.act_as(:'farmer');
select is((select count(*)::int from public.sites), 1, 'a farmer reads their own water system');
select ok((select count(*) from public.readings) > 0, 'a farmer reads its sensor readings');
select ok((select count(*) from public.assets) > 0, 'a farmer reads its infrastructure (for the map)');
select is((select count(*)::int from public.site_members), 1, 'a farmer reads only their own membership');
select is((select count(*)::int from public.profiles), 1, 'a farmer reads no staff profiles');
select is((select count(*)::int from public.audit_log), 0, 'a farmer reads no audit log');
select is((select count(*)::int from public.sms_messages), 0, 'a farmer reads no message log');
select is((select count(*)::int from public.customers), 0, 'a farmer reads no customer records');
select is((select count(*)::int from public.community_contacts), 0, 'a farmer reads no community contacts');
select is(public.farmer_dashboard() -> 'site' ->> 'id', :'site', 'the farmer dashboard opens the farmer''s water system');
select ok((public.farmer_dashboard() ->> 'can_control')::boolean, 'a farmer may request pump control on their own system');
select is(public.control_request(:'site', null, 'stop_pump', 'Tank overflowing at my farm') = 'not_authorised', false,
  'a farmer''s pump request is not refused for their role');
reset role;

-- Customer notices reach farmers with customer wording; staff events never do.
select public._notify('pump_auto_stopped', :'site', 'sites', :'site', null, '{"site":"Test","level":"96"}', array['customer'], null, 'info');
select is((select audience from public.notifications where recipient_profile_id = :'farmer' and event_type = 'pump_auto_stopped'),
  'customer', 'a farmer hears the tank-full notice as a customer');
select public._notify('incident_opened', :'site', 'sites', :'site', null, '{}', array['admin', 'operator', 'committee', 'technician'], null, 'info');
select is((select count(*)::int from public.notifications where recipient_profile_id = :'farmer' and incident_id is not null), 0,
  'a farmer never receives incident messages (so replies can never act on incidents)');

-- Users lists the farmer with the Farmer role; App access gives a linked customer the Farmer role.
select pg_temp.act_as(:'owner');
select is((select role::text from public.admin_list_users(:'site') where user_id = :'farmer'), 'farmer', 'Users shows the Farmer role');
select is(public.admin_customer_link((select id from public.customers where profile_id is null and kind = 'farm' order by account_no limit 1), :'farmer'),
  'ok', 'App access accepts a Farmer account (not staff)');
reset role;
select is((select count(*)::int from public.customers where profile_id = :'farmer'), 1, 'App access links a farmer member to their farm record');

select * from finish();
rollback;
