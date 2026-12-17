-- Plausibility check on manual meter readings (owner's choice 18 Dec 2026, option 1: warn, then allow a confirmed
-- reading with a reason). Expand-only, no new table.
--
-- A typed reading is "unusually high" when the water it implies since the last reading is more than 5 × the meter's
-- normal daily use (its last 7 days of readings) for the days that have passed, with an allowance of at least 2 m³ a
-- day and at least one day. The person may still save it by confirming with a reason; the confirmation and the
-- figures are audited. A meter's first reading is not checked. Simulated and device readings are unchanged.

create function public.meter_reading_record(p_meter uuid, p_reading numeric, p_confirm_reason text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_site uuid;
  v_last numeric;
  v_last_at timestamptz;
  v_week numeric;
  v_week_at timestamptz;
  v_normal numeric := 0;
  v_days numeric;
  v_used numeric;
  v_limit numeric;
  v_reason text := nullif(btrim(coalesce(p_confirm_reason, '')), '');
  v_high boolean := false;
begin
  select site_id into v_site from public.meters where id = p_meter;
  if v_site is null or not public._can_manage_site(v_site) then return jsonb_build_object('result', 'not_authorised'); end if;
  if p_reading is null or p_reading < 0 then return jsonb_build_object('result', 'invalid_reading'); end if;

  select reading_m3, read_at into v_last, v_last_at from public.meter_readings
   where meter_id = p_meter order by read_at desc limit 1;
  if v_last is not null and p_reading < v_last then
    return jsonb_build_object('result', 'reading_lower_than_last', 'last_m3', v_last);
  end if;

  if v_last is not null then
    select reading_m3, read_at into v_week, v_week_at from public.meter_readings
     where meter_id = p_meter and read_at <= v_last_at - interval '7 days' order by read_at desc limit 1;
    if v_week is not null and v_last_at > v_week_at then
      v_normal := greatest(0, (v_last - v_week) / (extract(epoch from (v_last_at - v_week_at)) / 86400.0));
    end if;
    v_days := greatest(extract(epoch from (now() - v_last_at)) / 86400.0, 1);
    v_used := p_reading - v_last;
    v_limit := greatest(5 * v_normal, 2) * v_days;
    v_high := v_used > v_limit;
    if v_high and (v_reason is null or char_length(v_reason) < 5) then
      return jsonb_build_object('result', 'unusually_high', 'used_m3', round(v_used, 3), 'days', round(v_days, 1),
        'normal_m3_day', round(v_normal, 3), 'limit_m3', round(v_limit, 3), 'last_m3', v_last);
    end if;
  end if;

  insert into public.meter_readings (meter_id, site_id, reading_m3, source, recorded_by)
  values (p_meter, v_site, p_reading, 'manual', (select auth.uid()));
  perform public._audit((select auth.uid()), 'web', v_site, 'meter', p_meter, 'meter_read',
    jsonb_build_object('reading_m3', p_reading)
      || case when v_high then jsonb_build_object('confirmed_unusually_high', true, 'reason', left(v_reason, 300),
           'used_m3', round(v_used, 3), 'days', round(v_days, 1), 'normal_m3_day', round(v_normal, 3), 'limit_m3', round(v_limit, 3))
         else '{}'::jsonb end);
  return jsonb_build_object('result', 'ok', 'confirmed_unusually_high', v_high);
end;
$$;

-- The earlier two-argument function (used by the app version deployed before this one) applies the same check, with
-- no way to confirm, so an unusually high reading can never slip through it. Contract later once unused.
create or replace function public.meter_reading_add(p_meter uuid, p_reading numeric) returns text
language sql security definer set search_path = '' as $$
  select public.meter_reading_record(p_meter, p_reading, null) ->> 'result';
$$;

revoke all on function public.meter_reading_record(uuid, numeric, text) from public, anon;
grant execute on function public.meter_reading_record(uuid, numeric, text) to authenticated;
