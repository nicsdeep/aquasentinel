-- Faster simulated controller (owner's request, 18 Dec 2026: "all scenario controls operate in real time … dispatch
-- immediately without waiting for scheduled processing"). On demonstration sites the SIMULATED local controller now
-- confirms a pump stop or start within about 2 to 7 seconds of the request (was 20 seconds, checked once a minute, so up to
-- 80 seconds). Nothing changes on real sites: no controller is installed, requests still expire after 30 minutes and
-- nothing is actuated. Same function, only the delay; expand-only.
create or replace function public._control_controller_tick() returns void
language plpgsql security definer set search_path = '' as $$
declare
  q public.control_requests;
  v_dev uuid;
  v_word text;
  v_flow numeric;
begin
  for q in select * from public.control_requests where status = 'awaiting_controller' and is_simulated
             and requested_at < now() - interval '2 seconds' order by requested_at for update skip locked loop
    update public.devices set simulation_pump = case when q.action = 'stop_pump' then 'off' end,
      -- Simulation only: a restart is accepted only after a repair is recorded, so the simulated pipe is repaired.
      simulation_scenario = case when q.action = 'start_pump' and simulation_scenario = 'pipeline_leak' then 'normal'
                                 else simulation_scenario end
      where site_id = q.site_id and is_simulated and revoked_at is null;
    v_word := case when q.action = 'stop_pump' then 'stopped' else 'started' end;
    update public.control_requests set status = 'confirmed', confirmed_at = now(),
      result_note = format('Simulated local controller confirmed: pump %s.', v_word)
      where id = q.id;
    perform public._audit(null, 'system', q.site_id, case when q.incident_id is null then 'site' else 'incident' end,
      coalesce(q.incident_id, q.site_id), 'control_confirmed',
      jsonb_build_object('action', q.action, 'request', q.id, 'controller', 'simulated'));
    perform public._notify('control_confirmed', q.site_id, 'control_requests', q.id, q.incident_id,
      jsonb_build_object('site', (select name from public.sites where id = q.site_id),
        'reference', coalesce((select reference from public.incidents where id = q.incident_id), '-'),
        'pump_en', v_word, 'pump_sw', case when q.action = 'stop_pump' then 'imezimwa' else 'imewashwa' end),
      array['admin', 'operator'], null, 'warning');
    -- Readings follow at once, so every screen shows the pump's new state. A confirmed start runs the simulated pump
    -- even outside daylight hours (like demo_simulate 'recovery'); afterwards the normal solar schedule continues.
    for v_dev in select id from public.devices where site_id = q.site_id and is_simulated and revoked_at is null loop
      if q.action = 'start_pump' then
        v_flow := round((12.0 + random() * 0.8)::numeric, 1);
        perform public._ingest(v_dev, (select last_seq + 1 from public.devices where id = v_dev), now(),
          jsonb_build_array(jsonb_build_object('metric', 'pump_running', 'value', 1),
                            jsonb_build_object('metric', 'flow_rate', 'value', v_flow),
                            jsonb_build_object('metric', 'outlet_flow', 'value', v_flow - 0.1),
                            jsonb_build_object('metric', 'pressure', 'value', 3.6)),
          'simulated');
      else
        perform public._simulate_step(v_dev, now());
      end if;
    end loop;
  end loop;
  for q in update public.control_requests set status = 'expired',
      result_note = 'No confirmation from a local controller. Remote control is not installed here: act at the site.'
    where status = 'awaiting_controller' and not is_simulated and requested_at < now() - interval '30 minutes'
    returning * loop
    perform public._audit(null, 'system', q.site_id, case when q.incident_id is null then 'site' else 'incident' end,
      coalesce(q.incident_id, q.site_id), 'control_expired', jsonb_build_object('action', q.action, 'request', q.id));
  end loop;
end;
$$;

-- Checked every 5 seconds (pg_cron interval schedule; scheduling the same name replaces the old every-minute job).
select cron.schedule('aquasentinel-controller', '5 seconds', 'select public._control_controller_tick()');
