-- Demonstration faults write far fewer rows (18 Dec 2026, found while making closing automatic): the fast-forward
-- moved every past simulated reading back 12 minutes (2,549 rows locally, many more in production), so Realtime hit
-- its messages-per-second limit and open screens missed the new incident or its close. Now only the readings inside
-- the 12-minute window move. Expand-only: one function redefined.
-- Copied from 20261218110100_solar_river_incidents.sql; change: the window on the shift.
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
      -- Fast-forward the SIMULATED clock by 12 minutes, then record 12 minutes of the fault. This shows the
      -- sustained-duration rule live without waiting; field data is never shifted. Only the readings inside the
      -- window move back (18 Dec 2026): shifting the whole history updated thousands of rows, and Realtime dropped
      -- the messages that followed, so open screens missed the incident.
      update public.readings set measured_at = measured_at - make_interval(mins => v_minutes)
        where device_id = v_dev and source = 'simulated' and measured_at > now() - make_interval(mins => v_minutes + 1);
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
