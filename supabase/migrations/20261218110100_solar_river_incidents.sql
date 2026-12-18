-- Solar failure and a low river raise incidents (owner's request, 18 Dec 2026: "make solar failure and low river also
-- raise incidents"). On SIMULATED water systems only:
--   * "Solar power failure": the battery stops charging and falls below 23 V for 10 minutes (a 24 V bank never falls
--     that low while the panels charge it, day or night, so night-time is never mistaken for a failure);
--   * "River too low at the intake": the intake level sensor reads below 20% of the safe working depth for 10 minutes.
-- The simulation page sends "solar_fault" and "source_low" through demo_simulate for a signed-in committee member or
-- administrator; readings go through _ingest and the ordinary rules, so incidents and alerts are the usual ones
-- (administrators including the owner, owner/operator, committee). Recovery is the usual telemetry recovery.
-- Expand-only: two scenario values, two demonstration rules, no new table.

alter table public.devices drop constraint if exists devices_simulation_scenario_check;
alter table public.devices add constraint devices_simulation_scenario_check
  check (simulation_scenario in ('normal', 'pump_fault', 'pipeline_leak', 'solar_fault', 'source_low'));

-- Ingestion accepts the intake level (0-100 %). Copied from 20261217050100_incidents_v2.sql; change: one plausibility row.
CREATE OR REPLACE FUNCTION public._ingest(p_device uuid, p_seq bigint, p_measured_at timestamp with time zone, p_readings jsonb, p_source text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_dev public.devices;
  v_item jsonb;
  v_metric public.metric;
  v_value double precision;
  v_unit text;
  v_accepted int := 0;
  v_duplicates int := 0;
  v_rejected jsonb := '[]'::jsonb;
  v_rows int;
  v_min double precision;
  v_max double precision;
begin
  select * into v_dev from public.devices where id = p_device;
  if v_dev.id is null or v_dev.revoked_at is not null then
    return jsonb_build_object('ok', false, 'error', 'device_not_authorised');
  end if;
  if p_measured_at > now() + interval '2 minutes' then
    return jsonb_build_object('ok', false, 'error', 'timestamp_in_future');
  end if;
  if p_measured_at < now() - interval '7 days' then
    return jsonb_build_object('ok', false, 'error', 'timestamp_too_old');
  end if;
  if jsonb_typeof(p_readings) <> 'array' or jsonb_array_length(p_readings) = 0 or jsonb_array_length(p_readings) > 10 then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;

  for v_item in select * from jsonb_array_elements(p_readings) loop
    begin
      v_metric := (v_item ->> 'metric')::public.metric;
      v_value := (v_item ->> 'value')::double precision;
    exception when others then
      v_rejected := v_rejected || jsonb_build_object('item', v_item, 'reason', 'unknown_metric_or_value');
      continue;
    end;
    -- Plausibility ranges and canonical units per metric.
    select lo, hi, u into v_min, v_max, v_unit from (values
      ('pump_running'::public.metric, 0::float8, 1::float8, 'on/off'),
      ('flow_rate', 0, 200, 'm³/h'),
      ('tank_level', 0, 100, '%'),
      ('battery_voltage', 0, 60, 'V'),
      ('solar_power', 0, 50, 'kW'),
      ('outlet_flow', 0, 200, 'm³/h'),
      ('pressure', 0, 16, 'bar'),
      ('source_level', 0, 100, '%')) as t(m, lo, hi, u) where m = v_metric;
    if v_value is null or v_value < v_min or v_value > v_max
       or (v_metric = 'pump_running' and v_value not in (0, 1)) then
      v_rejected := v_rejected || jsonb_build_object('metric', v_metric, 'value', v_value, 'reason', 'implausible_value');
      continue;
    end if;
    insert into public.readings (device_id, site_id, metric, value, unit, measured_at, seq, source)
    values (p_device, v_dev.site_id, v_metric, v_value, v_unit, p_measured_at, p_seq, p_source)
    on conflict (device_id, seq, metric) do nothing;
    get diagnostics v_rows = row_count;
    if v_rows = 1 then v_accepted := v_accepted + 1; else v_duplicates := v_duplicates + 1; end if;
  end loop;

  update public.devices set last_seen_at = greatest(coalesce(last_seen_at, p_measured_at), p_measured_at),
    last_seq = greatest(last_seq, p_seq) where id = p_device;

  if v_accepted > 0 then
    perform public._evaluate_rules(v_dev.site_id);
    -- Device-health recovery only for live data (not while back-filling buffered history).
    if p_measured_at > now() - interval '5 minutes' then
      perform public.check_device_health();
    end if;
  end if;
  if jsonb_array_length(v_rejected) > 0 then
    perform public._audit(null, 'device', v_dev.site_id, 'device', p_device, 'readings_rejected',
      jsonb_build_object('seq', p_seq, 'rejected', v_rejected));
  end if;
  return jsonb_build_object('ok', true, 'accepted', v_accepted, 'duplicates', v_duplicates, 'rejected', v_rejected);
end;
$function$;

-- SIMULATED step. Copied from 20261218100000_simulation_dashboard_link.sql; changes: the two scenarios and the intake
-- level reading.
CREATE OR REPLACE FUNCTION public._simulate_step(p_device uuid, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_dev public.devices;
  v_tz text;
  v_tank double precision;
  v_set jsonb;
  v_flow numeric;
begin
  select * into v_dev from public.devices where id = p_device and is_simulated;
  if v_dev.id is null then return jsonb_build_object('ok', false, 'error', 'not_simulated'); end if;
  select timezone into v_tz from public.sites where id = v_dev.site_id;
  select value into v_tank from public.readings where device_id = p_device and metric = 'tank_level'
    order by measured_at desc, id desc limit 1;
  v_set := public._simulated_reading_set(p_at, v_tz, coalesce(v_dev.simulation_scenario, 'normal'), coalesce(v_tank, 62));
  -- The simulated local controller holds the pump stopped after a confirmed stop request.
  if v_dev.simulation_pump = 'off' then
    v_set := jsonb_set(jsonb_set(jsonb_set(jsonb_set(v_set, '{0,value}', '0'), '{1,value}', '0'), '{5,value}', '0'), '{6,value}', '0.2');
  elsif v_dev.simulation_scenario in ('solar_fault', 'source_low') then
    -- Solar failure: no power, the battery stops charging and runs down, the pump stops. Low river: the controller
    -- keeps the pump off to protect it from running dry.
    v_set := jsonb_set(jsonb_set(jsonb_set(jsonb_set(v_set, '{0,value}', '0'), '{1,value}', '0'), '{5,value}', '0'), '{6,value}', '0.2');
    if v_dev.simulation_scenario = 'solar_fault' then
      v_set := jsonb_set(jsonb_set(v_set, '{3,value}', to_jsonb(round((22.4 + random() * 0.4)::numeric, 1))), '{4,value}', '0');
    end if;
  elsif v_dev.simulation_pump = 'on' and coalesce(v_dev.simulation_scenario, 'normal') = 'normal' then
    v_flow := round((12.0 + random() * 0.9)::numeric, 1);
    v_set := jsonb_set(jsonb_set(jsonb_set(jsonb_set(v_set, '{0,value}', '1'), '{1,value}', to_jsonb(v_flow)),
      '{5,value}', to_jsonb(v_flow - 0.1)), '{6,value}', to_jsonb(round((3.4 + random() * 0.4)::numeric, 1)));
  end if;
  v_set := jsonb_set(v_set, '{2,value}', to_jsonb(round(public._next_tank_level(coalesce(v_tank, 62), jsonb_set(v_set, '{1,value}', v_set -> 5 -> 'value'),
    least(60, greatest(1, extract(epoch from (p_at - coalesce(v_dev.last_seen_at, p_at - interval '10 minutes'))) / 60.0)),
    extract(hour from (p_at at time zone v_tz)))::numeric, 1)));
  -- Intake level sensor (% of the safe working depth).
  v_set := v_set || jsonb_build_array(jsonb_build_object('metric', 'source_level', 'value',
    case when v_dev.simulation_scenario = 'source_low' then round((8 + random() * 6)::numeric, 0)
         else round((72 + random() * 8)::numeric, 0) end));
  return public._ingest(p_device, v_dev.last_seq + 1, p_at, v_set, 'simulated');
end;
$function$;

-- Demonstration input: "solar_fault" and "source_low". Copied from 20261218100000_simulation_dashboard_link.sql;
-- changes: the two scenarios (fast-forwarded like a pump fault) and a restored battery and river on recovery.
CREATE OR REPLACE FUNCTION public.demo_simulate(p_site uuid, p_scenario text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_role public.member_role := public.site_role(p_site);
  v_dev uuid;
  v_i int;
  v_minutes int;
  v_flow numeric;
begin
  if not exists (select 1 from public.sites where id = p_site and is_simulated) then
    return jsonb_build_object('ok', false, 'error', 'simulation_only_on_simulated_sites');
  end if;
  if v_role is null or v_role not in ('committee', 'admin') then
    return jsonb_build_object('ok', false, 'error', 'not_authorised');
  end if;
  if p_scenario not in ('pump_fault', 'pipeline_leak', 'recovery', 'tank_full', 'pump_on', 'pump_off',
                        'solar_fault', 'source_low') then
    return jsonb_build_object('ok', false, 'error', 'unknown_scenario');
  end if;
  v_minutes := 12;
  for v_dev in select id from public.devices where site_id = p_site and is_simulated and revoked_at is null loop
    if p_scenario in ('pump_fault', 'pipeline_leak', 'solar_fault', 'source_low') then
      -- Fast-forward the SIMULATED clock by 12 minutes, then record 12 minutes of "pump running, no flow".
      -- This shows the sustained-duration rule live without waiting; field data is never shifted.
      update public.readings set measured_at = measured_at - make_interval(mins => v_minutes)
        where device_id = v_dev and source = 'simulated';
      update public.devices set simulation_scenario = p_scenario, simulation_pump = null,
        last_seen_at = last_seen_at - make_interval(mins => v_minutes) where id = v_dev;
      for v_i in reverse (v_minutes - 1)..0 loop
        perform public._simulate_step(v_dev, now() - make_interval(mins => v_i));
      end loop;
    elsif p_scenario in ('pump_on', 'pump_off') then
      -- The pump switched on or off at the site in the simulation page (18 Dec 2026). The simulated unit holds that
      -- state on every later reading (a running pump fills the tank until the full-tank guard asks for a stop).
      update public.devices set simulation_scenario = 'normal',
        simulation_pump = case when p_scenario = 'pump_on' then 'on' else 'off' end where id = v_dev;
      perform public._simulate_step(v_dev, now());
    elsif p_scenario = 'tank_full' then
      -- The tank has filled while the pump runs (forced running pump, even outside daylight hours).
      update public.devices set simulation_scenario = 'normal', simulation_pump = null where id = v_dev;
      v_flow := round((12.0 + random() * 0.8)::numeric, 1);
      perform public._ingest(v_dev, (select last_seq + 1 from public.devices where id = v_dev), now(),
        jsonb_build_array(jsonb_build_object('metric', 'pump_running', 'value', 1),
                          jsonb_build_object('metric', 'flow_rate', 'value', v_flow),
                          jsonb_build_object('metric', 'outlet_flow', 'value', v_flow - 0.1),
                          jsonb_build_object('metric', 'pressure', 'value', 3.6),
                          jsonb_build_object('metric', 'tank_level', 'value', 96)),
        'simulated');
    else
      -- Restored flow, as reported after a repair (forced running pump, even outside daylight hours).
      update public.devices set simulation_scenario = 'normal', simulation_pump = null where id = v_dev;
      v_flow := round((12.0 + random() * 0.8)::numeric, 1);
      perform public._ingest(v_dev, (select last_seq + 1 from public.devices where id = v_dev), now(),
        jsonb_build_array(jsonb_build_object('metric', 'pump_running', 'value', 1),
                          jsonb_build_object('metric', 'flow_rate', 'value', v_flow),
                          jsonb_build_object('metric', 'outlet_flow', 'value', v_flow - 0.1),
                          jsonb_build_object('metric', 'pressure', 'value', 3.6),
                          jsonb_build_object('metric', 'battery_voltage', 'value', 25.8),
                          jsonb_build_object('metric', 'source_level', 'value', 78)),
        'simulated');
    end if;
  end loop;
  perform public._audit((select auth.uid()), 'web', p_site, 'site', p_site, 'demonstration_input',
    jsonb_build_object('scenario', p_scenario, 'note', 'SIMULATED readings injected through the validation and rule pipeline'));
  return jsonb_build_object('ok', true, 'scenario', p_scenario);
end;
$function$;

insert into public.alert_rules (site_id, name, name_sw, explanation, metric, condition, threshold, sustain_minutes,
  severity, suspected_cause, recommended_action, problem_reference, asset_id)
select s.id, 'Solar power failure', 'Umeme wa jua umekatika',
  'The battery bank is below 23 V for 10 minutes: the solar panels are not charging it, so the pump has no power.',
  'battery_voltage', 'below', 23, 10, 'needs_attention',
  'Solar panels, wiring or the charge controller have failed.',
  'Inspect the panels, wiring and charge controller, repair, and confirm the battery is charging again.',
  'IFSL brief §3.2: solar downtimes',
  (select a.id from public.assets a where a.site_id = s.id and a.kind = 'solar_power' order by a.created_at limit 1)
from public.sites s
where s.is_simulated
  and not exists (select 1 from public.alert_rules r where r.site_id = s.id and r.metric = 'battery_voltage');

insert into public.alert_rules (site_id, name, name_sw, explanation, metric, condition, threshold, sustain_minutes,
  severity, suspected_cause, recommended_action, problem_reference, asset_id)
select s.id, 'River too low at the intake', 'Mto uko chini sana kwenye kisima',
  'The intake level is below 20% of the safe working depth for 10 minutes: the pump is kept off so it does not run dry.',
  'source_level', 'below', 20, 10, 'needs_attention',
  'Dry season or a blocked intake: not enough water at the intake to pump safely.',
  'Check the intake and the river level, clear any blockage, and restart the pump only when the level has recovered.',
  'Project rules §5: physical devices and fault detection',
  (select a.id from public.assets a where a.site_id = s.id and a.kind = 'intake_pump' order by a.created_at limit 1)
from public.sites s
where s.is_simulated
  and not exists (select 1 from public.alert_rules r where r.site_id = s.id and r.metric = 'source_level');
