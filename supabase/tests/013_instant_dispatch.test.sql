-- Database tests (pgTAP): instant dispatch, delivery stages, replies on the incident timeline, plain wording
-- (owner's request, 17 Dec 2026).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(10);

\set site '5a1e0000-0000-4000-8000-000000000001'
\set op '5a1e0000-0000-4000-8000-0000000000a1'

create temp table q0 as select count(*)::int as n from net.http_request_queue;

-- 1. Without the scheduled tick (local, CI) nothing calls outside.
insert into public.sms_messages (site_id, profile_id, direction, channel, phone_masked, body, status, is_simulated)
values (:'site', :'op', 'outbound', 'sms', '+254 ••• ••101', 'Test', 'queued', false);
select is((select count(*)::int from net.http_request_queue) - (select n from q0), 0,
  'No outside call when the dispatch tick is not scheduled (local and CI databases)');

-- 2. In production (tick scheduled) a queued SMS calls the sender at once, once per transaction.
select cron.schedule('aquasentinel-sms-dispatch', '* * * * *', 'select 1');
insert into public.sms_messages (site_id, profile_id, direction, channel, phone_masked, body, status, is_simulated)
values (:'site', :'op', 'outbound', 'sms', '+254 ••• ••101', 'Test 2', 'queued', false);
select is((select count(*)::int from net.http_request_queue) - (select n from q0), 1,
  'A queued SMS calls /api/sms/dispatch at once');
insert into public.sms_messages (site_id, profile_id, direction, channel, phone_masked, body, status, is_simulated)
values (:'site', :'op', 'outbound', 'sms', '+254 ••• ••101', 'Test 3', 'queued', false);
select is((select count(*)::int from net.http_request_queue) - (select n from q0), 1,
  'Everything queued in the same transaction goes in one call');
select ok((select url = 'https://ifsl.vercel.app/api/sms/dispatch' from net.http_request_queue order by id desc limit 1),
  'The call goes to the dispatch route');

-- 3. Delivery stages are recorded separately.
select ok((select count(*) >= 1 from public.sms_claim_outbound(50)), 'The sender claims the queued SMS');
select ok((select bool_and(dispatched_at is not null) from public.sms_messages where body like 'Test%'),
  'Claiming records the dispatch time');
select public.sms_record_send((select id from public.sms_messages where body = 'Test 2'), true, 'ATXid_test', null);
select ok((select sent_at is not null and status = 'sent' from public.sms_messages where body = 'Test 2'),
  'Africa''s Talking''s acceptance records the sent time');

-- 4. A reply about an incident appears on the incident's timeline.
select set_config('request.jwt.claims', json_build_object('sub', '5a1e0000-0000-4000-8000-0000000000a3',
  'role', 'authenticated')::text, true);
set local role authenticated;
select public.demo_simulate(:'site', 'pump_fault');
reset role;
\set inc '(select id from public.incidents where site_id = ''5a1e0000-0000-4000-8000-000000000001'' and status <> ''closed'' order by detected_at desc limit 1)'
select public._handle_reply(:'op', null, :'site', :inc, 'Pump checked, intake was blocked', 'sms', false);
select ok(exists (select 1 from public.incident_timeline where incident_id = :inc and action = 'reply_received'
  and details ->> 'text' = 'Pump checked, intake was blocked'), 'The reply shows on the incident timeline');

-- 5. Wording: short, plain, no reply instructions until two-way SMS is live.
select ok(not exists (select 1 from public.notification_templates where 'sms' = any (channels)
  and event_type like 'incident_%' and (body ~* 'reply|jibu')), 'No incident SMS asks people to reply');
select ok((select length(public._render(body, jsonb_build_object('reference', 'AS-0019', 'site', 'Ngomano Community Water System',
  'alert', 'No water flow while the pump runs'), 'en')) <= 160 from public.notification_templates
  where event_type = 'incident_detected' and audience = 'admin' and locale = 'en'), 'A new-alert SMS for administrators fits in one SMS');

select * from finish();
rollback;
