-- Database tests (pgTAP): alert SMS queue for Africa's Talking (claim, send result, delivery report, grants).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(15);

\set site '5a1e0000-0000-4000-8000-000000000001'
\set tech '5a1e0000-0000-4000-8000-0000000000a2'

update public.profiles set phone_e164 = '+254700000333' where id = :'tech';
-- Start from an empty queue so the test sees only its own rows.
update public.sms_messages set status = 'sent' where status = 'queued';

insert into public.sms_messages (id, site_id, profile_id, direction, phone_masked, body, status, is_simulated) values
  ('5a1e0000-0000-4000-8000-00000000c001', :'site', :'tech', 'outbound', '+2547•••333', 'Real alert', 'queued', false),
  ('5a1e0000-0000-4000-8000-00000000c002', :'site', :'tech', 'outbound', '+2547•••333', 'Demo alert', 'queued', true);
insert into public.sms_messages (id, site_id, profile_id, direction, phone_masked, body, status, is_simulated, created_at) values
  ('5a1e0000-0000-4000-8000-00000000c003', :'site', :'tech', 'outbound', '+2547•••333', 'Old alert', 'queued', false,
   now() - interval '2 days');

-- 1. Claim
select results_eq(
  $$select id, phone, body from public.sms_claim_outbound(20)$$,
  $$values ('5a1e0000-0000-4000-8000-00000000c001'::uuid, '+254700000333'::text, 'Real alert'::text)$$,
  'Only queued alerts of real sites are claimed, with the recipient''s verified number');
select is((select attempts from public.sms_messages where id = '5a1e0000-0000-4000-8000-00000000c001'), 1::smallint,
  'A claim counts one attempt');
select is((select count(*) from public.sms_claim_outbound(20)), 0::bigint, 'A claimed message is not claimed twice');

-- 2. Failed send is retried, then failed after 3 attempts
select public.sms_record_send('5a1e0000-0000-4000-8000-00000000c001', false, null, 'Africa''s Talking could not be reached');
select is((select status from public.sms_messages where id = '5a1e0000-0000-4000-8000-00000000c001'), 'queued'::sms_status,
  'A failed first attempt stays queued for retry');
update public.sms_messages set attempts = 3 where id = '5a1e0000-0000-4000-8000-00000000c001';
select public.sms_record_send('5a1e0000-0000-4000-8000-00000000c001', false, null, 'Live SMS not approved yet');
select is((select status from public.sms_messages where id = '5a1e0000-0000-4000-8000-00000000c001'), 'failed'::sms_status,
  'The third failed attempt marks the message failed');

-- 3. Accepted send, then the delivery report
update public.sms_messages set status = 'queued', attempts = 1, claimed_at = now()
where id = '5a1e0000-0000-4000-8000-00000000c001';
select public.sms_record_send('5a1e0000-0000-4000-8000-00000000c001', true, 'ATXid_test_1', null);
select is((select status from public.sms_messages where id = '5a1e0000-0000-4000-8000-00000000c001'), 'sent'::sms_status,
  'Accepted by Africa''s Talking is "sent", not "delivered"');
select is(public.sms_delivery_report('ATXid_unknown', 'Success'), false, 'A report for an unknown message changes nothing');
select is(public.sms_delivery_report('ATXid_test_1', 'Buffered'), false, 'An intermediate status changes nothing');
select is(public.sms_delivery_report('ATXid_test_1', 'Success'), true, 'A Success report is recorded');
select ok((select status = 'delivered' and delivered_at is not null from public.sms_messages
  where id = '5a1e0000-0000-4000-8000-00000000c001'), 'Only the provider''s confirmation makes a message "delivered"');
select is(public.sms_delivery_report('ATXid_test_1', 'Failed'), false, 'A delivered message is never changed back');
select is((select status from public.sms_messages where id = '5a1e0000-0000-4000-8000-00000000c002'), 'queued'::sms_status,
  'Demo alerts are never sent');
select is((select attempts from public.sms_messages where id = '5a1e0000-0000-4000-8000-00000000c003'), 0::smallint,
  'Alerts older than 24 hours are never sent');

-- 4. Only the server may call the queue functions
select ok(not has_function_privilege('anon', 'public.sms_claim_outbound(integer)', 'execute')
  and not has_function_privilege('anon', 'public.sms_delivery_report(text, text)', 'execute'),
  'Visitors cannot claim or confirm messages');
select ok(not has_function_privilege('authenticated', 'public.sms_claim_outbound(integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.sms_record_send(uuid, boolean, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.sms_delivery_report(text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public._sms_dispatch_tick()', 'execute'),
  'Signed-in people cannot claim, record or confirm messages');

select * from finish();
rollback;
