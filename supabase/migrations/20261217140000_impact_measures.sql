-- Impact measures and smart-meter hardware ingestion (18 Dec 2026, IFSL judging readiness). Expand-only, no new table.
--
-- 1. incident_report gains evidence-based conservation and response measures, computed only from recorded readings,
--    notifications and controller confirmations (keys added; existing keys unchanged):
--      leaks                         suspected pipeline leaks in the period
--      water_lost_m3                 estimated water lost in those leaks (inlet minus outlet flow, over time)
--      leak_rate_m3_h                mean loss rate while a leak ran (inlet minus outlet flow)
--      water_kept_m3                 estimated water kept by protective pump stops: the leak's own loss rate before
--                                    the stop × the hours the pump stayed off until flow was restored
--      protective_stops              confirmed protective pump stops
--      mean_minutes_to_alert         detection → first notification
--      mean_minutes_to_protective_stop  detection → controller confirmation
-- 2. ingest_meter_readings(device_key, readings): a field gateway (a registered, revocable device) sends smart-meter
--    readings for meters on its own water system, with the same key check and rate limit as ingest_readings.

create or replace function public._leak_measures(p_incident uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_inc public.incidents;
  v_start timestamptz;
  v_end timestamptz;
  v_stop timestamptz;
  v_lost double precision;
  v_rate double precision;
begin
  select * into v_inc from public.incidents where id = p_incident;
  if v_inc.id is null then return null; end if;
  v_start := coalesce((v_inc.evidence ->> 'window_start')::timestamptz, v_inc.detected_at);
  v_end := coalesce(v_inc.recovered_at, v_inc.closed_at, now());
  select min(confirmed_at) into v_stop from public.control_requests
   where incident_id = v_inc.id and action = 'stop_pump' and status = 'confirmed';

  with x as (
    select f.measured_at as at, greatest(0, f.value - o.value) as lost_m3_h,
           coalesce(lead(f.measured_at) over (order by f.measured_at), f.measured_at + interval '5 minutes') as next_at
    from public.readings f
    join public.readings o on o.device_id = f.device_id and o.seq = f.seq and o.measured_at = f.measured_at and o.metric = 'outlet_flow'
    where f.site_id = v_inc.site_id and f.metric = 'flow_rate' and f.measured_at >= v_start and f.measured_at <= v_end)
  select sum(lost_m3_h * least(extract(epoch from (next_at - at)) / 3600.0, 0.25)),
         avg(lost_m3_h) filter (where lost_m3_h > 0 and (v_stop is null or at <= v_stop))
    into v_lost, v_rate
  from x;

  return jsonb_build_object(
    'lost_m3', coalesce(v_lost, 0),
    'rate_m3_h', v_rate,
    'stopped_at', v_stop,
    'kept_m3', case when v_stop is null or v_rate is null then 0
                    else v_rate * greatest(0, extract(epoch from (v_end - v_stop)) / 3600.0) end);
end;
$$;

create or replace function public.incident_report(p_sites uuid[], p_days integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  with s as (select id from public.sites where id = any (p_sites) and public.site_access(id) is not null),
  i as (select i.*, r.name as rule, r.condition from public.incidents i join s on s.id = i.site_id left join public.alert_rules r on r.id = i.rule_id
        where i.detected_at >= now() - make_interval(days => least(greatest(p_days, 1), 90))),
  l as (select i.id, i.detected_at, public._leak_measures(i.id) as m from i where i.condition = 'flow_imbalance'),
  a as (select i.id, min(n.created_at) - i.detected_at as to_alert from i join public.notifications n on n.incident_id = i.id group by i.id, i.detected_at)
  select jsonb_build_object(
    'total', (select count(*) from i),
    'closed', (select count(*) from i where status = 'closed'),
    'open', (select count(*) from i where status <> 'closed'),
    'needs_attention', (select count(*) from i where severity = 'needs_attention'),
    'mean_hours_to_acknowledge', (select round((avg(extract(epoch from acknowledged_at - detected_at)) / 3600)::numeric, 1) from i where acknowledged_at is not null),
    'mean_hours_to_restore', (select round((avg(extract(epoch from recovered_at - detected_at)) / 3600)::numeric, 1) from i where recovered_at is not null),
    'by_rule', coalesce((select jsonb_agg(jsonb_build_object('rule', rule, 'count', n) order by n desc) from (select coalesce(rule, 'Reported problem') as rule, count(*) as n from i group by 1) x), '[]'),
    'leaks', (select count(*) from l),
    'water_lost_m3', (select round(coalesce(sum((m ->> 'lost_m3')::numeric), 0), 1) from l),
    'leak_rate_m3_h', (select round(avg((m ->> 'rate_m3_h')::numeric), 2) from l),
    'water_kept_m3', (select round(coalesce(sum((m ->> 'kept_m3')::numeric), 0), 1) from l),
    'protective_stops', (select count(*) from l where m ->> 'stopped_at' is not null),
    'mean_minutes_to_alert', (select round((avg(extract(epoch from to_alert)) / 60)::numeric, 1) from a),
    'mean_minutes_to_protective_stop', (select round((avg(extract(epoch from (m ->> 'stopped_at')::timestamptz - detected_at)) / 60)::numeric, 1)
                                          from l where m ->> 'stopped_at' is not null)
  );
$$;

create function public.ingest_meter_readings(p_device_key text, p_readings jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_device public.devices;
  v_count integer;
  v_item jsonb;
  v_meter public.meters;
  v_value numeric;
  v_at timestamptz;
  v_last numeric;
  v_saved integer := 0;
  v_rejected jsonb := '[]';
begin
  if p_device_key is null or length(p_device_key) < 32 or jsonb_typeof(p_readings) is distinct from 'array'
     or jsonb_array_length(p_readings) > 200 then
    return jsonb_build_object('ok', false, 'error', 'device_not_authorised');
  end if;
  select * into v_device from public.devices
   where key_hash = encode(extensions.digest(p_device_key, 'sha256'), 'hex') and revoked_at is null;
  if v_device.id is null then return jsonb_build_object('ok', false, 'error', 'device_not_authorised'); end if;
  -- The same per-device window as ingest_readings: at most 30 calls a minute, every call counted.
  update public.devices set
    rate_window_count = case when rate_window_started_at is null or rate_window_started_at <= now() - interval '1 minute'
                             then 1 else rate_window_count + 1 end,
    rate_window_started_at = case when rate_window_started_at is null or rate_window_started_at <= now() - interval '1 minute'
                                  then now() else rate_window_started_at end,
    last_seen_at = now()
   where id = v_device.id
   returning rate_window_count into v_count;
  if v_count > 30 then return jsonb_build_object('ok', false, 'error', 'rate_limited'); end if;

  for v_item in select * from jsonb_array_elements(p_readings) loop
    select * into v_meter from public.meters where serial = v_item ->> 'serial' and site_id = v_device.site_id and status <> 'removed';
    begin
      v_value := (v_item ->> 'reading_m3')::numeric;
      v_at := coalesce((v_item ->> 'read_at')::timestamptz, now());
    exception when others then
      v_value := null;
    end;
    if v_meter.id is null then
      v_rejected := v_rejected || jsonb_build_object('serial', v_item ->> 'serial', 'error', 'unknown_meter');
    elsif v_value is null or v_value < 0 or v_at > now() + interval '5 minutes' then
      v_rejected := v_rejected || jsonb_build_object('serial', v_meter.serial, 'error', 'invalid_reading');
    elsif exists (select 1 from public.meter_readings where meter_id = v_meter.id and read_at = v_at) then
      null; -- an exact replay (offline buffer resent): already recorded
    else
      v_last := public._meter_at(v_meter.id, v_at);
      if v_value < coalesce(v_last, 0) then
        v_rejected := v_rejected || jsonb_build_object('serial', v_meter.serial, 'error', 'reading_lower_than_last');
      else
        insert into public.meter_readings (meter_id, site_id, reading_m3, read_at, source)
        values (v_meter.id, v_meter.site_id, v_value, v_at, 'device');
        v_saved := v_saved + 1;
      end if;
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'saved', v_saved, 'rejected', v_rejected);
end;
$$;

revoke all on function public._leak_measures(uuid), public.ingest_meter_readings(text, jsonb) from public, anon, authenticated;
grant execute on function public.ingest_meter_readings(text, jsonb) to anon, authenticated;
grant execute on function public.incident_report(uuid[], integer) to authenticated;
