-- Database tests (pgTAP): evidence-based impact measures in incident_report and smart-meter readings from a field
-- gateway (ingest_meter_readings).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(12);

\set site '5a1e0000-0000-4000-8000-000000000001'
\set op '5a1e0000-0000-4000-8000-0000000000a1'
\set inc '00000000-0000-4000-8000-0000000002a0'
\set gw '00000000-0000-4000-8000-0000000002d0'

-- A leak with known readings: 3 m³/h pumped in, 1 m³/h arriving (2 m³/h lost) for 30 minutes from detection; the
-- protective stop is confirmed 10 minutes after detection and flow is restored 40 minutes after detection.
insert into public.incidents (id, reference, site_id, rule_id, title, severity, detected_at, status, recovered_at)
values (:'inc', 'AS-T020', :'site', (select id from public.alert_rules where site_id = :'site' and condition = 'flow_imbalance' limit 1),
  'Test leak', 'needs_attention', now() - interval '60 minutes', 'recovered', now() - interval '20 minutes');
insert into public.readings (device_id, site_id, metric, value, unit, measured_at, seq, source)
select d.id, :'site', m.metric::public.metric, m.v, 'm3/h', now() - interval '60 minutes' + make_interval(mins => g * 5), 900000 + g, 'simulated'
from (select id from public.devices where site_id = :'site' limit 1) d,
     generate_series(0, 5) g,
     (values ('flow_rate', 3.0), ('outlet_flow', 1.0)) m(metric, v);
insert into public.control_requests (site_id, incident_id, action, origin, channel, reason, status, confirmed_at)
values (:'site', :'inc', 'stop_pump', 'protective', 'system', 'Suspected leak', 'confirmed', now() - interval '50 minutes');

select is(round((public._leak_measures(:'inc') ->> 'rate_m3_h')::numeric, 2), 2.00, 'leak rate is inlet minus outlet flow');
select is(round((public._leak_measures(:'inc') ->> 'lost_m3')::numeric, 2), 1.00, 'water lost = 2 m³/h over 30 minutes of readings');
select is(round((public._leak_measures(:'inc') ->> 'kept_m3')::numeric, 2), 1.00, 'water kept = leak rate × 30 minutes the pump stayed off');

create function pg_temp.act_as(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;
select pg_temp.act_as(:'op');
select ok((public.incident_report(array[:'site'::uuid], 7) ->> 'leaks')::int >= 1, 'incident_report counts leaks');
select ok((public.incident_report(array[:'site'::uuid], 7) ->> 'water_kept_m3')::numeric >= 1, 'incident_report sums water kept');
select ok((public.incident_report(array[:'site'::uuid], 7) ->> 'mean_minutes_to_protective_stop') is not null, 'time to protective stop is reported');
select throws_ok($$ select public._leak_measures('00000000-0000-4000-8000-0000000002a0') $$, '42501', null, 'the helper is not callable by people');
reset role;

-- A registered gateway on the water system sends meter readings.
insert into public.devices (id, site_id, name, key_hash, key_hint)
values (:'gw', :'site', 'Meter gateway', encode(extensions.digest('gateway-key-0123456789abcdef0123456789', 'sha256'), 'hex'), 'gw');
set local role anon;
select is(public.ingest_meter_readings('wrong-key-0123456789abcdef0123456789xx', '[]') ->> 'error', 'device_not_authorised', 'an unknown key is refused');
select is((public.ingest_meter_readings('gateway-key-0123456789abcdef0123456789',
  jsonb_build_array(jsonb_build_object('serial', 'NM-4587', 'reading_m3', 99999, 'read_at', now() - interval '1 minute'))) ->> 'saved')::int, 1, 'a valid reading is saved');
reset role;
select is((select source from public.meter_readings where reading_m3 = 99999), 'device', 'it is recorded as a device reading');
set local role anon;
select is((public.ingest_meter_readings('gateway-key-0123456789abcdef0123456789',
  jsonb_build_array(jsonb_build_object('serial', 'NM-4587', 'reading_m3', 1, 'read_at', now()))) -> 'rejected' -> 0 ->> 'error'),
  'reading_lower_than_last', 'a meter reading never goes backwards');
select is((public.ingest_meter_readings('gateway-key-0123456789abcdef0123456789',
  jsonb_build_array(jsonb_build_object('serial', 'NOT-A-METER', 'reading_m3', 5))) -> 'rejected' -> 0 ->> 'error'),
  'unknown_meter', 'a gateway reads only meters on its own water system');
reset role;

select * from finish();
rollback;
