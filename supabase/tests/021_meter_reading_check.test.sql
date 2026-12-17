-- Database tests (pgTAP): plausibility check on manual meter readings (warn, then a confirmed reading with a reason).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(9);

\set op '5a1e0000-0000-4000-8000-0000000000a1'

create temp table m as select id, (select reading_m3 from public.meter_readings r where r.meter_id = meters.id order by read_at desc limit 1) as last
  from public.meters where serial = 'NM-4587';
grant select on m to authenticated;

create function pg_temp.act_as(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;
select pg_temp.act_as(:'op');

select is(public.meter_reading_record((select id from m), (select last + 0.5 from m), null) ->> 'result', 'ok', 'a normal reading is recorded');
select is(public.meter_reading_record((select id from m), (select last + 10000 from m), null) ->> 'result', 'unusually_high', 'a reading far above normal use is stopped');
select ok((public.meter_reading_record((select id from m), (select last + 10000 from m), null) ->> 'used_m3')::numeric > 9999, 'the warning gives the water it implies');
select is(public.meter_reading_record((select id from m), (select last + 10000 from m), 'ok') ->> 'result', 'unusually_high', 'a confirmation needs a real reason');
select is(public.meter_reading_add((select id from m), (select last + 10000 from m)), 'unusually_high', 'the earlier function cannot bypass the check');
select is(public.meter_reading_record((select id from m), (select last + 10000 from m), 'Burst pipe at the customer''s home') ->> 'confirmed_unusually_high', 'true', 'a confirmed reading with a reason is recorded');
select is(public.meter_reading_record((select id from m), (select last from m), null) ->> 'result', 'reading_lower_than_last', 'a reading never goes backwards');
reset role;

select is((select details ->> 'reason' from public.audit_log where action = 'meter_read' and details ? 'confirmed_unusually_high' order by id desc limit 1),
  'Burst pipe at the customer''s home', 'the confirmation and its reason are audited');
select is((select count(*)::int from public.meter_readings where meter_id = (select id from m) and reading_m3 > (select last + 1 from m)), 1, 'only the confirmed high reading was saved');

select * from finish();
rollback;
