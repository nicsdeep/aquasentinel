-- Database tests (pgTAP): customers, smart meters, bills and payments. Providers manage customers and bills; county
-- oversight and technicians read no customer, billing or payment records; bills are idempotent; a simulated M-Pesa
-- payment is confirmed only by the simulated provider, with a receipt and a recorded SMS; real sites have no provider.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(18);

\set site '5a1e0000-0000-4000-8000-000000000001'
\set op '5a1e0000-0000-4000-8000-0000000000a1'
\set tech '5a1e0000-0000-4000-8000-0000000000a2'
\set real '00000000-0000-4000-8000-0000000000e2'
\set county_admin '00000000-0000-4000-8000-0000000000d3'

create function pg_temp.act_as(p_user uuid, p_signed_in_seconds_ago integer default 60) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'amr', json_build_array(json_build_object('method', 'otp',
      'timestamp', extract(epoch from now())::bigint - p_signed_in_seconds_ago)))::text, true);
  set local role authenticated;
$$;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', :'county_admin', 'authenticated', 'authenticated', 'county.bill@example.com', '',
  '{"full_name":"County Billing Test"}', now(), now());
insert into public.organisation_members (organisation_id, user_id)
values ((select id from public.organisations where name = 'Makueni County'), :'county_admin');
insert into public.sites (id, name, location) values (:'real', 'Real Test Water Point', 'Test');
insert into public.site_members (site_id, user_id, role) values (:'real', :'op', 'operator');

-- Demonstration data is present and consistent.
select ok((select count(*) from public.customers where site_id = :'site') >= 30, 'the demonstration site has customers');
select ok(not exists (select 1 from public.bills where amount_kes <> round(usage_m3 * price_per_m3 + fixed_charge, 0)), 'every bill is usage × tariff + fixed charge');
select is((select count(*)::int from public.meter_status where usage_status = 'higher' and site_id = :'site'), 1, 'one meter uses more than twice its daily average');

-- Operator adds a customer with a meter and SMS consent.
select pg_temp.act_as(:'op');
select is((public.customer_save(null, :'site', 'Test Customer', '0712000001', 'household', 'Ngomano Centre', 'NM-T001', true) ->> 'result'), 'ok', 'an operator adds a customer');
select ok(exists (select 1 from public.customers c join public.community_contacts k on k.id = c.contact_id
  where c.full_name = 'Test Customer' and k.phone_e164 = '+254712000001'), 'the consenting customer becomes an SMS contact');
select is((public.customer_save(null, :'site', 'Second', null, 'household', 'Ngomano Centre', 'NM-T001', false) ->> 'result'), 'meter_taken', 'a meter belongs to one customer');
reset role;
select pg_temp.act_as(:'op', 3600);
select is((public.customer_save(null, :'site', 'Late Customer', null, 'household', 'Ngomano Centre', null, false) ->> 'result'), 'reauth_required', 'customer changes need a recent code');
reset role;

-- Bills are idempotent: generating the same month again adds nothing.
select pg_temp.act_as(:'op');
select is((public.bills_generate(:'site', (date_trunc('month', now()) - interval '1 month')::date) ->> 'bills')::int, 0, 'last month''s bills are not issued twice');
select is((public.bills_generate(:'site', current_date) ->> 'result'), 'month_not_finished', 'the current month is not billed yet');

-- Simulated M-Pesa: pending until the simulated provider confirms; receipt and SMS recorded.
select is((public.payment_request((select id from public.bills where site_id = :'site' and status = 'issued' order by number limit 1),
  '0712000002', 50) ->> 'result'), 'ok', 'a simulated M-Pesa payment is requested');
reset role;
select is((select status from public.payments where method = 'mpesa_simulated' and status = 'pending' limit 1), 'pending', 'the request waits for the provider');
update public.payments set requested_at = now() - interval '1 minute' where status = 'pending';
select public._payments_simulated_tick();
select ok(exists (select 1 from public.payments where amount_kes = 50 and status = 'confirmed' and receipt_no like 'RCT-%'), 'the simulated provider confirms with a receipt');
select ok(exists (select 1 from public.bills b join public.payments p on p.bill_id = b.id where p.amount_kes = 50 and b.status = 'part_paid'), 'a part payment marks the bill part paid');
select ok(exists (select 1 from public.notifications where event_type = 'payment_received'), 'the customer is told by SMS (recorded on the demonstration site)');

-- Real sites have no payment provider yet.
insert into public.customers (id, site_id, account_no, full_name, zone) values ('00000000-0000-4000-8000-0000000000c1', :'real', 'R-1', 'Real Customer', 'Centre');
insert into public.bills (site_id, customer_id, number, period_start, period_end, opening_m3, closing_m3, usage_m3, price_per_m3, fixed_charge, amount_kes, due_on)
values (:'real', '00000000-0000-4000-8000-0000000000c1', 'INV-TEST-REAL', '2026-01-01', '2026-01-31', 0, 1, 1, 100, 0, 100, '2026-02-14');
select pg_temp.act_as(:'op');
select is((public.payment_request((select id from public.bills where number = 'INV-TEST-REAL'), '0712000003', 100) ->> 'result'), 'provider_not_configured', 'a real site has no M-Pesa provider');
reset role;

-- County oversight and technicians read no customers, bills or payments.
select pg_temp.act_as(:'county_admin');
select is((select count(*)::int from public.customers) + (select count(*)::int from public.bills) + (select count(*)::int from public.payments), 0, 'county oversight reads no customer, bill or payment');
select is(public.billing_summary(array[:'site'::uuid]), null, 'county oversight gets no billing summary');
reset role;
select pg_temp.act_as(:'tech');
select is((select count(*)::int from public.customers), 0, 'a technician reads no customers');
reset role;

select * from finish();
rollback;
