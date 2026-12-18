-- Simulation page linked to the demonstration water system (owner's request, 18 Dec 2026): "when i do the simulation
-- … if i turn pump on, it shows water running, when i do fault it shows as notification and an issue to the
-- dashboard and then notifications occur to the committee members or admins".
-- The simulation page calls demo_simulate for a signed-in committee member or administrator of a SIMULATED water
-- system only; anonymous visitors keep the page-only simulation. Readings still go through _ingest and the alert
-- rules, so incidents and notifications are the ordinary ones (actor null: every administrator is told).
-- Expand-only: one more allowed value for devices.simulation_pump, two more demonstration scenarios.

alter table public.devices drop constraint if exists devices_simulation_pump_check;
alter table public.devices add constraint devices_simulation_pump_check check (simulation_pump in ('on', 'off'));

-- SIMULATED step: a pump switched on in the simulation keeps running whatever the hour (solar schedule otherwise).
-- Copied from 20261217050100_incidents_v2.sql; change: the simulation_pump = 'on' branch.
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
  elsif v_dev.simulation_pump = 'on' and coalesce(v_dev.simulation_scenario, 'normal') = 'normal' then
    v_flow := round((12.0 + random() * 0.9)::numeric, 1);
    v_set := jsonb_set(jsonb_set(jsonb_set(jsonb_set(v_set, '{0,value}', '1'), '{1,value}', to_jsonb(v_flow)),
      '{5,value}', to_jsonb(v_flow - 0.1)), '{6,value}', to_jsonb(round((3.4 + random() * 0.4)::numeric, 1)));
  end if;
  v_set := jsonb_set(v_set, '{2,value}', to_jsonb(round(public._next_tank_level(coalesce(v_tank, 62), jsonb_set(v_set, '{1,value}', v_set -> 5 -> 'value'),
    least(60, greatest(1, extract(epoch from (p_at - coalesce(v_dev.last_seen_at, p_at - interval '10 minutes'))) / 60.0)),
    extract(hour from (p_at at time zone v_tz)))::numeric, 1)));
  return public._ingest(p_device, v_dev.last_seq + 1, p_at, v_set, 'simulated');
end;
$function$;

-- Demonstration input gains "pump_on" and "pump_off" (SIMULATED sites only, committee or administrator, audited).
-- Copied from 20261217200000_farmer_access.sql; change: the two scenarios.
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
  if p_scenario not in ('pump_fault', 'pipeline_leak', 'recovery', 'tank_full', 'pump_on', 'pump_off') then
    return jsonb_build_object('ok', false, 'error', 'unknown_scenario');
  end if;
  v_minutes := 12;
  for v_dev in select id from public.devices where site_id = p_site and is_simulated and revoked_at is null loop
    if p_scenario in ('pump_fault', 'pipeline_leak') then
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
                          jsonb_build_object('metric', 'pressure', 'value', 3.6)),
        'simulated');
    end if;
  end loop;
  perform public._audit((select auth.uid()), 'web', p_site, 'site', p_site, 'demonstration_input',
    jsonb_build_object('scenario', p_scenario, 'note', 'SIMULATED readings injected through the validation and rule pipeline'));
  return jsonb_build_object('ok', true, 'scenario', p_scenario);
end;
$function$;

