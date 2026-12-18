-- Database tests (pgTAP): the one notification engine, replies by SMS and app, community contacts, permissions.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(42);
-- The demonstration customers (metering_billing) are community contacts too; keep them out of these counts.
update public.community_contacts set opted_out_at = now() where consent_source = 'Demonstration customer (simulated)';

\set site '5a1e0000-0000-4000-8000-000000000001'
\set op '5a1e0000-0000-4000-8000-0000000000a1'
\set tech '5a1e0000-0000-4000-8000-0000000000a2'
\set com '5a1e0000-0000-4000-8000-0000000000a3'
\set boss '00000000-0000-4000-8000-0000000000fd'
\set c_en '00000000-0000-4000-8000-0000000000c1'
\set c_sw '00000000-0000-4000-8000-0000000000c2'
\set c_out '00000000-0000-4000-8000-0000000000c3'

create function pg_temp.act_as(p_user uuid, p_signed_in_seconds_ago integer default 60) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'amr', json_build_array(json_build_object('method', 'otp',
      'timestamp', extract(epoch from now())::bigint - p_signed_in_seconds_ago)))::text, true);
  set local role authenticated;
$$;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', :'boss', 'authenticated', 'authenticated', 'boss@example.com', '',
  '{"full_name": "Platform Admin"}', now(), now());
select public._grant_platform_owner(:'boss');
insert into public.community_contacts (id, site_id, full_name, phone_e164, locale, consent_source) values
  (:'c_en', :'site', 'Kioko household', '+254711000001', 'en', 'Signed form at the water point'),
  (:'c_sw', :'site', null, '+254711000002', 'sw', 'Village meeting, verbal consent'),
  (:'c_out', :'site', 'Moved away', '+254711000003', 'sw', 'Signed form');
update public.community_contacts set opted_out_at = now() where id = :'c_out';
update public.profiles set phone_e164 = '+254722000001' where id = :'boss';
insert into public.push_subscriptions (profile_id, endpoint, p256dh, auth)
values (:'op', 'https://push.example.com/op', 'key', 'auth');

-- 1. Pump fault: every affected role, in their own language, once ------------------------------------------------
select pg_temp.act_as(:'com');
select public.demo_simulate(:'site', 'pump_fault');
reset role;
\set inc '(select id from public.incidents where site_id = ''5a1e0000-0000-4000-8000-000000000001'' order by created_at desc, reference desc limit 1)'

select results_eq(
  format($$select audience from public.notifications where incident_id = %s and event_type = 'incident_detected' order by audience$$, :'inc'),
  $$values ('admin'), ('committee'), ('operator')$$,
  'A new fault reaches administrator, owner/operator and committee (owner decision 17 Dec 2026)');
select is((select count(*)::int from public.notifications where incident_id = :inc and event_type = 'service_disruption'), 2,
  'Community contacts who consented hear about the interruption; the one who opted out does not');
select ok(not exists (select 1 from public.notifications where incident_id = :inc and recipient_profile_id = :'tech'),
  'A technician hears nothing until the job is assigned to them');
select ok((select body like 'AquaSentinel: Maji katika%' and body not like '%Jibu%' and body not like '%Pampu%' from public.notifications
  where recipient_contact_id = :'c_sw' and event_type = 'service_disruption'),
  'Community wording is a plain Kiswahili service notice with no technical detail');
select ok((select 'sms' = any (channels) and body like '%ALERT AS-%' and body like '%Status: Open%' and body like '%Action: %' and body not like '%Reply%' from public.notifications
  where incident_id = :inc and recipient_profile_id = :'boss'),
  'Administrators get an SMS with the site, the status and what to do');
select is((select push_status from public.notifications where incident_id = :inc and recipient_profile_id = :'op'), 'pending',
  'Push is queued only for people with a push subscription');
select is((select push_status from public.notifications where incident_id = :inc and recipient_profile_id = :'com'), 'none',
  'No push without a subscription');
select is((select count(*)::int from public.sms_messages where incident_id = :inc and direction = 'outbound'
  and notification_id is not null and status = 'sent' and is_simulated), 4,
  'On a demo site, demo accounts and community contacts are recorded as sent, never texted (operator, committee, two contacts)');
select is((select status::text || '/' || is_simulated::text from public.sms_messages where incident_id = :inc
  and profile_id = :'boss' and channel = 'sms'), 'queued/false',
  'On a demo site a real person (not a demo account) with a number gets a real SMS, queued for Africa''s Talking');
select is((select count(*)::int from public.notifications where incident_id = :inc), 5,
  'Five recipients notified in total');
select public._notify_incident(:inc);
select is((select count(*)::int from public.notifications where incident_id = :inc), 5,
  'Notifying the same incident again sends nothing twice');

-- 2. In-app: read, acknowledge, reply -----------------------------------------------------------------------------
select pg_temp.act_as(:'op');
select is((select count(*)::int from public.notifications where recipient_profile_id = :'op' and read_at is null), 1,
  'The operator sees one unread notification');
select is((select count(*)::int from public.notifications where recipient_contact_id is not null), 2,
  'A manager reads the site''s community notifications');
select is(public.notification_acknowledge((select id from public.notifications where recipient_profile_id = :'op' and incident_id = :inc)),
  'ok', 'Acknowledge from the bell');
reset role;
select is((select status::text from public.incidents where id = :inc), 'acknowledged', 'The incident itself is acknowledged');
select ok((select 'sms' = any (channels) and body like '%Status: Acknowledged by%' from public.notifications
  where incident_id = :inc and event_type = 'incident_acknowledged' and recipient_profile_id = :'boss'),
  'Administrators are told by SMS who acknowledged it');
select ok(not exists (select 1 from public.notifications where event_type = 'incident_acknowledged' and recipient_profile_id = :'op'),
  'Nobody is told about their own action');
select pg_temp.act_as(:'op');
select is(public.notification_reply((select id from public.notifications where recipient_profile_id = :'op' and incident_id = :inc
  and event_type = 'incident_detected'), '2') ->> 'result', 'ok', 'The operator assigns a technician by replying 2 in the app');
reset role;
select is((select assigned_to from public.incidents where id = :inc), :'tech'::uuid, 'The incident is assigned');
select pg_temp.act_as(:'tech');
select is((select count(*)::int from public.notifications where recipient_profile_id <> :'tech'), 0,
  'A technician reads only their own notifications');
select is((select count(*)::int from public.notifications where event_type = 'incident_assigned'), 1,
  'The assigned technician now has the job');
select is(public.notification_acknowledge((select id from public.notifications where recipient_profile_id = :'op')), 'not_found',
  'Nobody can act on someone else''s notification');
reset role;
select results_eq(
  format($$select audience from public.notifications where incident_id = %s and event_type = 'incident_assigned' order by audience$$, :'inc'),
  $$values ('admin'), ('technician')$$,
  'Assignment reaches the technician and administrators (the operator assigned it; the committee is not told)');
select ok(exists (select 1 from public.notifications where event_type = 'reply' and recipient_profile_id = :'op'
  and channels = array['inapp']), 'An app reply is answered in the app');
select ok(not exists (select 1 from public.sms_messages s join public.notifications n on n.id = s.notification_id
  where n.event_type = 'reply' and n.recipient_profile_id = :'op' and s.channel = 'sms'), 'An app reply is never texted');

-- 3. SMS replies: contacts, unknown numbers, privileged commands --------------------------------------------------
select is(public.sms_receive('+254711000001', 'MAJI') ->> 'result', 'water_status', 'A community contact asks for the water status');
select ok((select body like 'Water at%problem is being fixed%' from public.notifications
  where recipient_contact_id = :'c_en' and event_type = 'reply'), 'The answer is in the contact''s language');
select is(public.sms_receive('+254711000001', '1') ->> 'result', 'not_authorised', 'A community contact cannot acknowledge an incident');
select is(public.sms_receive('+254799999999', 'MAJI') ->> 'error', 'unknown_sender', 'An unknown number gets nothing');
select is(public.sms_receive('+254711000003', 'MAJI') ->> 'error', 'unknown_sender', 'A contact who opted out gets nothing');
select is(public.sms_receive('+254711000002', 'Maji ni machafu leo') ->> 'result', 'message_received',
  'Free text is kept for the inbox');
select ok(exists (select 1 from public.notifications where event_type = 'message_received' and recipient_profile_id = :'op'),
  'Managers are told about a new message');
select is(public.sms_receive('+254711000002', 'ACHA') ->> 'result', 'opted_out', 'Replying ACHA opts out');
select ok((select opted_out_at is not null from public.community_contacts where id = :'c_sw'), 'The opt-out is recorded');

-- 4. Recovery and closure tell the community once -----------------------------------------------------------------
select pg_temp.act_as(:'com');
select public.demo_simulate(:'site', 'recovery');
reset role;
select is((select count(*)::int from public.notifications where incident_id = :inc and event_type = 'service_restored'), 1,
  'Service restored goes only to contacts still subscribed who were told about the interruption');
select results_eq(
  format($$select audience from public.notifications where incident_id = %s and event_type = 'incident_recovered' order by audience$$, :'inc'),
  $$values ('admin'), ('committee'), ('operator'), ('technician')$$,
  'Flow restored reaches administrators, owner/operator, committee and the assigned technician');

-- 5. Managers only: announcements, retries, templates, contacts --------------------------------------------------
select pg_temp.act_as(:'tech');
select is(public.comms_send_announcement(:'site', array['community'], 'T', 'B', 'T', 'B') ->> 'error', 'not_authorised',
  'A technician cannot send announcements');
select is(public.comms_contact_save(null, :'site', 'X', '+254711000009', 'en', 'Form') ->> 'error', 'not_authorised',
  'A technician cannot add contacts');
reset role;
select pg_temp.act_as(:'op', 3600);
select is(public.comms_send_announcement(:'site', array['technician'], 'T', 'B', 'T', 'B') ->> 'error', 'reauth_required',
  'Announcements need a recent sign-in code');
reset role;
update public.sites set is_simulated = false where id = :'site';
select pg_temp.act_as(:'op');
select is((public.comms_send_announcement(:'site', array['technician', 'committee'], 'Water off Tuesday', 'Repairs 9-12.',
  'Maji kukatika Jumanne', 'Matengenezo 3-6.') ->> 'recipients')::int, 2, 'An announcement reaches the chosen audiences');
select is(public.comms_template_save('reply', 'operator', 'en', 'AquaSentinel', '{text}'), 'not_authorised',
  'Only the platform administrator edits templates');
reset role;
select is((select status::text from public.sms_messages where profile_id = :'tech' and direction = 'outbound'
  and channel = 'sms' order by created_at desc limit 1), 'queued',
  'On a real site the announcement SMS is queued for Africa''s Talking, not shown as delivered');

select * from finish();
rollback;
