-- Intelligent incident management (owner decision, 17 Dec 2026), step 2 of 2. Expand-only.
--
-- 1. Suspected leak: rule condition `flow_imbalance` compares the water pumped in (flow_rate) with the water arriving at
--    storage (outlet_flow) on the same readings; incidents and rules name the asset they concern.
-- 2. Control requests (owner's Option A): AquaSentinel REQUESTS that a local controller stops or starts a pump and shows
--    the request as confirmed only when the controller confirms it. Protective stop requests are automatic for a
--    suspected leak; people request from the app (recent code) or by SMS (STOP PUMP / ZIMA PAMPU, then YES). On a
--    demonstration site a SIMULATED controller answers; on real sites nothing is actuated remotely (no controller is
--    installed) and an unanswered request expires with a note to act at the site. SMS never operates equipment.
-- 3. Evidence photos: private Storage bucket `incident-evidence` (path <site>/<incident>/<file>) and `incident_evidence`.
-- 4. `incident_detail(reference)`: one read for the incident page, scoped like the dashboards (county: no personal data).
-- 5. Demonstration: scenario `pipeline_leak`, simulated outlet flow and pressure, and a leak rule on simulated sites.

-- Assets concerned ------------------------------------------------------------------------------------------------
alter table public.alert_rules add column if not exists asset_id uuid references public.assets (id) on delete set null;
alter table public.incidents add column if not exists asset_id uuid references public.assets (id) on delete set null;
create index if not exists incidents_asset_idx on public.incidents (asset_id);
comment on column public.incidents.asset_id is 'The asset the incident concerns (from its rule), e.g. the rising main for a suspected leak.';

-- Demonstration scenarios gain the pipeline leak (the check is widened, never narrowed).
alter table public.devices drop constraint if exists devices_simulation_scenario_check;
alter table public.devices add constraint devices_simulation_scenario_check
  check (simulation_scenario in ('normal', 'pump_fault', 'pipeline_leak'));

-- The simulated controller's switch state for a demonstration device (never used for field devices).
alter table public.devices add column if not exists simulation_pump text check (simulation_pump in ('off'));
comment on column public.devices.simulation_pump is
  'SIMULATED only: "off" while the simulated local controller holds the pump stopped after a confirmed request.';

-- Control requests ------------------------------------------------------------------------------------------------
create type public.control_action as enum ('stop_pump', 'start_pump');
create type public.control_status as enum ('awaiting_controller', 'confirmed', 'rejected', 'expired');

create table public.control_requests (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites (id) on delete cascade,
  incident_id uuid references public.incidents (id) on delete set null,
  asset_id uuid references public.assets (id) on delete set null,
  action public.control_action not null,
  origin text not null check (origin in ('protective', 'manual')),
  channel public.action_channel not null,
  requested_by uuid references public.profiles (id) on delete set null,
  reason text not null check (char_length(reason) between 1 and 300),
  safety_checks jsonb not null default '[]',
  status public.control_status not null default 'awaiting_controller',
  controller text check (controller in ('simulated', 'field')),
  is_simulated boolean not null default false,
  requested_at timestamptz not null default now(),
  confirmed_at timestamptz,
  result_note text
);
create index control_requests_site_idx on public.control_requests (site_id, requested_at desc);
create index control_requests_incident_idx on public.control_requests (incident_id);
create unique index control_requests_one_pending on public.control_requests (site_id, action)
  where status = 'awaiting_controller';
comment on table public.control_requests is
  'Requests to a local pump controller. Confirmed only by the controller (simulated on demonstration sites). '
  'AquaSentinel never switches equipment itself; real remote actuation is not installed.';

alter table public.control_requests enable row level security;
create policy control_requests_read on public.control_requests for select to authenticated
  using (public.is_site_member(site_id) or public._oversight_access(site_id) is not null);

-- Evidence ----------------------------------------------------------------------------------------------------------
create table public.incident_evidence (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.incidents (id) on delete cascade,
  site_id uuid not null references public.sites (id) on delete cascade,
  object_path text not null unique,
  caption text check (char_length(caption) <= 120),
  uploaded_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index incident_evidence_incident_idx on public.incident_evidence (incident_id, created_at);
comment on table public.incident_evidence is
  'Photos taken by people at an incident (Storage bucket incident-evidence). Never seeded; county oversight never sees them.';

-- Who may see photos of a water system: its members, the Super administrator, and linked companies and committees
-- (never county oversight, which has no personal data). Who may add them: active members with a work role.
create function public._evidence_visible(p_site uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_site_member(p_site) or coalesce(public._oversight_access(p_site) in ('platform', 'company', 'committee'), false);
$$;
create function public._evidence_writer(p_site uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.site_role(p_site) in ('operator', 'technician', 'committee', 'admin'), false);
$$;
-- Storage paths start with the water system's id; anything else is refused (no cast errors on odd names).
create function public._evidence_path_site(p_name text) returns uuid
language sql immutable set search_path = '' as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(p_name, '/', 1)::uuid end;
$$;

alter table public.incident_evidence enable row level security;
create policy incident_evidence_read on public.incident_evidence for select to authenticated
  using (public._evidence_visible(site_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('incident-evidence', 'incident-evidence', false, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy incident_evidence_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'incident-evidence' and public._evidence_writer(public._evidence_path_site(name)));
create policy incident_evidence_view on storage.objects for select to authenticated
  using (bucket_id = 'incident-evidence' and public._evidence_visible(public._evidence_path_site(name)));

-- Record an uploaded photo against its incident (the upload itself is checked by the Storage policy above).
create function public.incident_evidence_add(p_incident uuid, p_path text, p_caption text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_inc public.incidents;
  v_caption text := nullif(btrim(coalesce(p_caption, '')), '');
begin
  select * into v_inc from public.incidents where id = p_incident;
  if v_inc.id is null then return 'not_found'; end if;
  if not public._evidence_writer(v_inc.site_id) then return 'not_authorised'; end if;
  if p_path is null or p_path not like v_inc.site_id::text || '/' || v_inc.id::text || '/%' then return 'invalid_path'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'incident-evidence' and name = p_path) then
    return 'not_uploaded';
  end if;
  if char_length(v_caption) > 120 then return 'caption_too_long'; end if;
  insert into public.incident_evidence (incident_id, site_id, object_path, caption, uploaded_by)
  values (v_inc.id, v_inc.site_id, p_path, v_caption, (select auth.uid()))
  on conflict (object_path) do nothing;
  perform public._audit((select auth.uid()), 'web', v_inc.site_id, 'incident', v_inc.id, 'evidence_added',
    jsonb_build_object('caption', v_caption));
  return 'ok';
end;
$$;

-- Control requests: one internal function for the app, SMS and the protective rule ----------------------------------
create function public._control_request(p_site uuid, p_incident uuid, p_action public.control_action, p_origin text,
  p_channel public.action_channel, p_actor uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_sim boolean;
  v_pump double precision;
  v_asset uuid;
  v_id uuid;
  v_checks jsonb := '[]';
  v_leak public.incidents;
begin
  select is_simulated into v_sim from public.sites where id = p_site;
  if v_sim is null then return jsonb_build_object('result', 'not_found'); end if;
  select value into v_pump from public.readings where site_id = p_site and metric = 'pump_running'
    order by measured_at desc, id desc limit 1;
  select id into v_asset from public.assets where site_id = p_site and kind = 'intake_pump' order by created_at limit 1;

  -- Safety checks (deterministic): never start into a suspected leak before a repair is recorded; no duplicates.
  select i.* into v_leak from public.incidents i join public.alert_rules r on r.id = i.rule_id
    where i.site_id = p_site and r.condition = 'flow_imbalance' and i.status in ('open', 'acknowledged', 'assigned')
    order by i.detected_at desc limit 1;
  if p_action = 'start_pump' then
    v_checks := v_checks || jsonb_build_object('check', 'no_unrepaired_leak', 'passed', v_leak.id is null or v_leak.action_taken is not null);
    if v_leak.id is not null and v_leak.action_taken is null then
      return jsonb_build_object('result', 'unsafe_leak_suspected', 'reference', v_leak.reference);
    end if;
  end if;
  if exists (select 1 from public.control_requests where site_id = p_site and action = p_action and status = 'awaiting_controller') then
    return jsonb_build_object('result', 'already_requested');
  end if;
  if p_action = 'stop_pump' and coalesce(v_pump, 0) = 0 then
    return jsonb_build_object('result', 'already_off');
  end if;
  if p_action = 'start_pump' and coalesce(v_pump, 0) = 1 then
    return jsonb_build_object('result', 'already_running');
  end if;
  v_checks := v_checks || jsonb_build_object('check', 'pump_state_read', 'passed', v_pump is not null);

  insert into public.control_requests (site_id, incident_id, asset_id, action, origin, channel, requested_by, reason,
    safety_checks, is_simulated, controller)
  values (p_site, p_incident, v_asset, p_action, p_origin, p_channel, p_actor, left(p_reason, 300), v_checks, v_sim,
    case when v_sim then 'simulated' else 'field' end)
  returning id into v_id;
  perform public._audit(p_actor, p_channel, p_site, case when p_incident is null then 'site' else 'incident' end,
    coalesce(p_incident, p_site), 'control_requested',
    jsonb_build_object('action', p_action, 'origin', p_origin, 'request', v_id, 'reason', p_reason,
      'simulated_controller', v_sim));
  return jsonb_build_object('result', 'ok', 'id', v_id);
end;
$$;

-- From the app: operators, technicians and site administrators, with a recent code.
create function public.control_request(p_site uuid, p_incident uuid, p_action text, p_reason text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if public.site_role(p_site) is null or public.site_role(p_site) not in ('operator', 'technician', 'admin') then
    return 'not_authorised';
  end if;
  if not public._recent_otp_sign_in() then return 'reauth_required'; end if;
  if p_action not in ('stop_pump', 'start_pump') then return 'invalid_action'; end if;
  if v_reason is null then return 'reason_required'; end if;
  if p_incident is not null and not exists (select 1 from public.incidents where id = p_incident and site_id = p_site) then
    return 'not_found';
  end if;
  return public._control_request(p_site, p_incident, p_action::public.control_action, 'manual', 'web', (select auth.uid()),
    v_reason) ->> 'result';
end;
$$;

-- Controller answers. On demonstration sites the SIMULATED controller confirms after about 20 seconds and switches the
-- simulated pump; on real sites a request nobody confirms expires after 30 minutes (no remote actuation is installed).
create function public._control_controller_tick() returns void
language plpgsql security definer set search_path = '' as $$
declare
  q public.control_requests;
  v_dev uuid;
  v_word text;
  v_flow numeric;
begin
  for q in select * from public.control_requests where status = 'awaiting_controller' and is_simulated
             and requested_at < now() - interval '20 seconds' order by requested_at for update skip locked loop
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

insert into public.notification_templates (event_type, audience, locale, title, body, channels, description) values
  ('control_confirmed', 'admin', 'en', 'Pump {pump_en}: {site}',
   E'AquaSentinel {reference}\nSite: {site}\nThe local controller confirmed: pump {pump_en}.',
   array['inapp', 'sms', 'push'], 'A local controller confirmed a pump stop or start request, for administrators.'),
  ('control_confirmed', 'admin', 'sw', 'Pampu {pump_sw}: {site}',
   E'AquaSentinel {reference}\nEneo: {site}\nKidhibiti cha eneo kimethibitisha: pampu {pump_sw}.',
   array['inapp', 'sms', 'push'], 'A local controller confirmed a pump stop or start request, for administrators.'),
  ('control_confirmed', 'operator', 'en', 'Pump {pump_en}: {site}',
   E'AquaSentinel {reference}\nSite: {site}\nThe local controller confirmed: pump {pump_en}.',
   array['inapp', 'sms', 'push'], 'A local controller confirmed a pump stop or start request, for the owner/operator.'),
  ('control_confirmed', 'operator', 'sw', 'Pampu {pump_sw}: {site}',
   E'AquaSentinel {reference}\nEneo: {site}\nKidhibiti cha eneo kimethibitisha: pampu {pump_sw}.',
   array['inapp', 'sms', 'push'], 'A local controller confirmed a pump stop or start request, for the owner/operator.')
on conflict do nothing;

-- Redefined functions (copied from the current definitions, changes marked by comments) -----------------

-- Readings: outlet flow (water arriving at storage) and line pressure are accepted with their units.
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
      ('pressure', 0, 16, 'bar')) as t(m, lo, hi, u) where m = v_metric;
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

-- SIMULATED readings gain outlet flow and pressure (appended, so earlier positions are unchanged).
CREATE OR REPLACE FUNCTION public._simulated_reading_set(p_at timestamp with time zone, p_tz text, p_scenario text, p_tank double precision)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_hour double precision := extract(hour from (p_at at time zone p_tz)) + extract(minute from (p_at at time zone p_tz)) / 60.0;
  v_solar double precision := greatest(0, 2.4 * sin(pi() * (v_hour - 6) / 12)) * (0.95 + random() * 0.1);
  v_pump double precision;
  v_flow double precision;
  v_out double precision;
  v_pres double precision;
begin
  if v_hour < 6 or v_hour > 18 then v_solar := 0; end if;
  if p_scenario = 'pump_fault' then
    v_pump := 1; v_flow := round((random() * 0.2)::numeric, 2);
  elsif v_solar > 0.6 then
    v_pump := 1; v_flow := round((12.0 + random() * 0.9)::numeric, 1);
  else
    v_pump := 0; v_flow := 0;
  end if;
  -- Water reaching storage and line pressure (17 Dec 2026). In a leak most of the pumped water is lost on the way.
  if p_scenario = 'pipeline_leak' then
    v_pump := 1; v_flow := round((12.0 + random() * 0.9)::numeric, 1);
    v_out := round((v_flow * (0.22 + random() * 0.06))::numeric, 1);
    v_pres := round((1.1 + random() * 0.2)::numeric, 1);
  elsif v_pump = 1 and v_flow > 5 then
    v_out := round(greatest(0, v_flow - random() * 0.3)::numeric, 1);
    v_pres := round((3.4 + random() * 0.4)::numeric, 1);
  elsif v_pump = 1 then
    v_out := v_flow; v_pres := round((0.3 + random() * 0.2)::numeric, 1);
  else
    v_out := 0; v_pres := 0.2;
  end if;
  return jsonb_build_array(
    jsonb_build_object('metric', 'pump_running', 'value', v_pump),
    jsonb_build_object('metric', 'flow_rate', 'value', v_flow),
    jsonb_build_object('metric', 'tank_level', 'value', round(p_tank::numeric, 1)),
    jsonb_build_object('metric', 'battery_voltage', 'value',
      round((case when v_solar > 0 then 25.6 else 24.1 end + random() * 0.4)::numeric, 1)),
    jsonb_build_object('metric', 'solar_power', 'value', round(v_solar::numeric, 2)),
    jsonb_build_object('metric', 'outlet_flow', 'value', v_out),
    jsonb_build_object('metric', 'pressure', 'value', v_pres));
end;
$function$;

-- SIMULATED step: honours the simulated controller and fills storage from the water that arrives.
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
  end if;
  v_set := jsonb_set(v_set, '{2,value}', to_jsonb(round(public._next_tank_level(coalesce(v_tank, 62), jsonb_set(v_set, '{1,value}', v_set -> 5 -> 'value'),
    least(60, greatest(1, extract(epoch from (p_at - coalesce(v_dev.last_seen_at, p_at - interval '10 minutes'))) / 60.0)),
    extract(hour from (p_at at time zone v_tz)))::numeric, 1)));
  return public._ingest(p_device, v_dev.last_seq + 1, p_at, v_set, 'simulated');
end;
$function$;

-- Demonstration input gains the pipeline_leak scenario (SIMULATED sites only, committee or administrator).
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
  if p_scenario not in ('pump_fault', 'pipeline_leak', 'recovery') then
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

-- Rules: suspected leak (flow_imbalance), the asset concerned, and the protective stop request.
CREATE OR REPLACE FUNCTION public._evaluate_rules(p_site uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.alert_rules;
  v_as_of timestamptz;
  v_tz text;
  v_from timestamptz;
  v_flow_min double precision;
  v_flow_max double precision;
  v_pump_min double precision;
  v_val_max double precision;
  v_covered boolean;
  v_triggered boolean;
  v_latest double precision;
  v_latest_pump double precision;
  v_active public.incidents;
  v_new_id uuid;
  v_unit text;
  v_metric_for_coverage public.metric;
  v_anchor timestamptz;
  v_imb_min double precision;
begin
  select timezone into v_tz from public.sites where id = p_site;
  -- Evaluate at the time of the newest reading, so buffered (late) data is judged on its own timeline.
  select max(measured_at) into v_as_of from public.readings where site_id = p_site;
  if v_as_of is null then return; end if;

  for r in select * from public.alert_rules where site_id = p_site and enabled
    and condition not in ('no_data', 'manual') loop
    v_from := v_as_of - make_interval(mins => r.sustain_minutes);
    v_metric_for_coverage := case when r.condition in ('pump_on_no_flow', 'pump_on_low_flow') then 'flow_rate'::public.metric
                                  else r.metric end;
    -- Sustained duration: anchor on the last reading at or before the window start (at most 10 min earlier).
    -- The condition must hold on that reading and on every reading after it, so it has lasted the full window.
    select max(measured_at) into v_anchor from public.readings
      where site_id = p_site and metric = v_metric_for_coverage
      and measured_at <= v_from and measured_at > v_from - interval '10 minutes';
    v_covered := v_anchor is not null;
    v_from := coalesce(v_anchor, v_from);

    v_triggered := false;
    if r.condition in ('pump_on_no_flow', 'pump_on_low_flow') then
      select min(value), max(value) into v_flow_min, v_flow_max from public.readings
        where site_id = p_site and metric = 'flow_rate' and measured_at between v_from and v_as_of;
      select min(value) into v_pump_min from public.readings
        where site_id = p_site and metric = 'pump_running' and measured_at between v_from and v_as_of;
      if r.condition = 'pump_on_no_flow' then
        v_triggered := coalesce(v_covered, false) and v_pump_min = 1 and v_flow_max < r.threshold;
      else
        -- Reduced (not zero) flow: mutually exclusive with the no-flow rule.
        v_triggered := coalesce(v_covered, false) and v_pump_min = 1 and v_flow_max < r.threshold and v_flow_min >= 0.5;
      end if;
      v_val_max := v_flow_max;
      v_unit := 'm³/h';
    elsif r.condition = 'flow_imbalance' then
      -- Suspected leak: water pumped in (flow_rate) that does not reach storage (outlet_flow), on the same readings,
      -- above the threshold for the whole window while the pump runs.
      select min(f.value - o.value), max(f.value - o.value), min(p.value) into v_imb_min, v_val_max, v_pump_min
      from public.readings f
      join public.readings o on o.device_id = f.device_id and o.seq = f.seq and o.measured_at = f.measured_at and o.metric = 'outlet_flow'
      left join public.readings p on p.device_id = f.device_id and p.seq = f.seq and p.measured_at = f.measured_at and p.metric = 'pump_running'
      where f.site_id = p_site and f.metric = 'flow_rate' and f.measured_at between v_from and v_as_of;
      v_triggered := coalesce(v_covered, false) and coalesce(v_pump_min, 0) = 1 and v_imb_min >= r.threshold;
      v_unit := 'm³/h';
    else
      select max(value), min(unit) into v_val_max, v_unit from public.readings
        where site_id = p_site and metric = r.metric and measured_at between v_from and v_as_of;
      v_triggered := coalesce(v_covered, false) and v_val_max < r.threshold;
      if r.condition = 'below_in_daylight' then
        -- The whole window must fall within 09:00-16:00 local time on the same day.
        v_triggered := v_triggered
          and (v_from at time zone v_tz)::date = (v_as_of at time zone v_tz)::date
          and (v_from at time zone v_tz)::time >= time '09:00'
          and (v_as_of at time zone v_tz)::time <= time '16:00';
      end if;
    end if;

    select * into v_active from public.incidents where rule_id = r.id and status <> 'closed';

    if v_triggered and v_active.id is null then
      insert into public.incidents (reference, site_id, rule_id, title, severity, evidence, detected_at, is_simulated, asset_id)
      select 'AS-' || lpad(nextval('public.incident_reference_seq')::text, 4, '0'), p_site, r.id, r.name, r.severity,
        jsonb_build_object('kind', r.condition, 'metric', coalesce(r.metric::text, 'flow_rate'),
          'value', round(v_val_max::numeric, 1), 'unit', v_unit, 'threshold', r.threshold,
          'minutes', r.sustain_minutes, 'window_start', v_from, 'window_end', v_as_of,
          'suspected_cause', r.suspected_cause, 'recommended_action', r.recommended_action,
          'rule_explanation', r.explanation),
        v_as_of, s.is_simulated, r.asset_id
      from public.sites s where s.id = p_site
      returning id into v_new_id;
      perform public._audit(null, 'system', p_site, 'incident', v_new_id, 'detected',
        jsonb_build_object('rule', r.name, 'suspected_cause', r.suspected_cause));
      perform public._notify_incident(v_new_id);
      -- Protective response to a suspected leak (owner decision 17 Dec 2026): ask the local controller to stop the pump.
      -- AquaSentinel never switches equipment itself; the stop counts only when the controller confirms it.
      if r.condition = 'flow_imbalance' then
        perform public._control_request(p_site, v_new_id, 'stop_pump', 'protective', 'system', null,
          format('Suspected leak: %s m³/h pumped but not reaching storage', round(v_val_max::numeric, 1)));
      end if;

    elsif v_triggered and v_active.status = 'recovered' then
      -- The fault came back after flow was restored (owner decision 17 Dec 2026): reopen the same incident, so there is
      -- still one incident per rule, and alert again. The dedupe key carries the recurrence number (audited just
      -- above), so every recurrence is announced once and never twice.
      update public.incidents set
        status = case when assigned_to is null then 'open'::public.incident_status else 'assigned'::public.incident_status end,
        recovered_at = null, recovery_method = null,
        evidence = evidence || jsonb_build_object('value', round(v_val_max::numeric, 1), 'unit', v_unit,
          'window_start', v_from, 'window_end', v_as_of, 'recurred_at', v_as_of)
        where id = v_active.id;
      perform public._audit(null, 'system', p_site, 'incident', v_active.id, 'recurred',
        jsonb_build_object('rule', r.name));
      perform public._notify('incident_detected', p_site, 'incident', v_active.id, v_active.id,
        public._incident_data(v_active.id) || jsonb_build_object('technician_id', v_active.assigned_to,
          'dedupe', 'recurred:' || (select count(*) from public.audit_log
                                     where entity_id = v_active.id and action = 'recurred')::text),
        case when v_active.assigned_to is null then array['admin', 'operator', 'committee']
             else array['admin', 'operator', 'committee', 'technician'] end,
        null, r.severity::text);

    elsif v_active.id is not null and v_active.status in ('open', 'acknowledged', 'assigned') then
      -- Telemetry recovery: the newest readings show the condition has cleared.
      if r.condition in ('pump_on_no_flow', 'pump_on_low_flow') then
        select value into v_latest from public.readings where site_id = p_site and metric = 'flow_rate'
          order by measured_at desc, id desc limit 1;
        select value into v_latest_pump from public.readings where site_id = p_site and metric = 'pump_running'
          order by measured_at desc, id desc limit 1;
        if v_latest_pump = 1 and v_latest >= r.threshold then
          perform public._mark_recovered(v_active.id, 'telemetry', null, 'system',
            format('Flow restored: %s m³/h', round(v_latest::numeric, 1)));
        end if;
      elsif r.condition = 'flow_imbalance' then
        -- Recovered only when the pump runs and the water arrives again: a stopped pump is not a repaired pipe.
        select f.value - o.value, p.value into v_latest, v_latest_pump
        from public.readings f
        join public.readings o on o.device_id = f.device_id and o.seq = f.seq and o.measured_at = f.measured_at and o.metric = 'outlet_flow'
        join public.readings p on p.device_id = f.device_id and p.seq = f.seq and p.measured_at = f.measured_at and p.metric = 'pump_running'
        where f.site_id = p_site and f.metric = 'flow_rate' order by f.measured_at desc, f.id desc limit 1;
        if v_latest_pump = 1 and v_latest < r.threshold then
          perform public._mark_recovered(v_active.id, 'telemetry', null, 'system',
            format('Water reaching storage again: difference %s m³/h', round(v_latest::numeric, 1)));
        end if;
      else
        select value into v_latest from public.readings where site_id = p_site and metric = r.metric
          order by measured_at desc, id desc limit 1;
        if v_latest >= r.threshold then
          perform public._mark_recovered(v_active.id, 'telemetry', null, 'system',
            format('Reading back above threshold: %s', round(v_latest::numeric, 1)));
        end if;
      end if;
    end if;
  end loop;
end;
$function$;

-- Replies: STOP PUMP / ZIMA PAMPU asks for confirmation; YES / NDIYO sends the request to the controller.
CREATE OR REPLACE FUNCTION public._handle_reply(p_profile uuid, p_contact uuid, p_site uuid, p_incident uuid, p_body text, p_channel action_channel, p_simulated boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_text text := left(trim(coalesce(p_body, '')), 480);
  v_cmd text := upper(split_part(trim(coalesce(p_body, '')), ' ', 1));
  -- Single-word commands must be the whole message, so ordinary sentences ("Maji ni machafu") stay messages.
  v_whole text := upper(trim(coalesce(p_body, '')));
  v_rest text := nullif(trim(substr(trim(coalesce(p_body, '')), length(split_part(trim(coalesce(p_body, '')), ' ', 1)) + 1)), '');
  v_locale text;
  v_sw boolean;
  v_sender text;
  v_role public.member_role;
  v_inc public.incidents;
  v_last_out public.sms_messages;
  v_inbound uuid;
  v_result text;
  v_reply text;
  v_tech uuid;
  v_status text;
  v_site_name text;
  v_report jsonb;
  v_awaiting text;
begin
  if p_profile is not null then
    select locale, full_name into v_locale, v_sender from public.profiles where id = p_profile;
    select role into v_role from public.site_members where site_id = p_site and user_id = p_profile;
  else
    select locale, coalesce(full_name, phone_masked) into v_locale, v_sender from public.community_contacts where id = p_contact;
  end if;
  v_sw := v_locale = 'sw';
  select name into v_site_name from public.sites where id = p_site;
  if p_incident is not null then select * into v_inc from public.incidents where id = p_incident; end if;
  if v_text = '' then return jsonb_build_object('ok', false, 'error', 'empty'); end if;

  insert into public.sms_messages (site_id, incident_id, profile_id, contact_id, direction, channel, phone_masked, body,
    status, is_simulated)
  values (p_site, p_incident, p_profile, p_contact, 'inbound', case when p_channel = 'sms' then 'sms' else 'app' end,
    case when p_contact is not null then (select phone_masked from public.community_contacts where id = p_contact)
         else public.mask_phone((select phone_e164 from public.profiles where id = p_profile)) end,
    v_text, 'received', p_simulated)
  returning id into v_inbound;

  if v_whole in ('YES', 'NDIYO') and p_profile is not null and exists (
      select 1 from public.sms_messages m where m.profile_id = p_profile and m.direction = 'outbound'
        and m.awaiting_confirmation = 'stop_pump' and m.created_at > now() - interval '10 minutes') then
    -- A confirmed pump stop request (owner decision 17 Dec 2026). It goes to the local controller as a request; SMS
    -- never switches equipment. Staff roles only, checked again here.
    update public.sms_messages set awaiting_confirmation = null
      where profile_id = p_profile and awaiting_confirmation = 'stop_pump';
    if v_role is null or v_role not in ('operator', 'technician', 'admin') then
      v_result := 'not_authorised';
    else
      v_report := public._control_request(p_site, coalesce(v_inc.id, (select i.id from public.incidents i
          where i.site_id = p_site and i.status in ('open', 'acknowledged', 'assigned') order by i.detected_at desc limit 1)),
        'stop_pump', 'manual', p_channel, p_profile, 'Requested by SMS');
      v_result := v_report ->> 'result';
      v_report := null;
    end if;
    v_reply := case v_result
      when 'ok' then case when v_sw then 'Ombi la kuzima pampu limetumwa. Utapata ujumbe kidhibiti kikithibitisha.'
                          else 'Pump stop requested. You will get a message when the local controller confirms it.' end
      when 'already_requested' then case when v_sw then 'Ombi la kuzima pampu tayari linasubiri kidhibiti.'
                                         else 'A pump stop request is already waiting for the controller.' end
      when 'already_off' then case when v_sw then 'Pampu tayari imezimwa.' else 'The pump is already off.' end
      else case when v_sw then format('Ombi halikutumwa (%s).', v_result) else format('Not requested (%s).', v_result) end end;
  elsif v_whole in ('1', '2', '3', 'YES', 'NDIYO') then
    if p_profile is null or v_role is null then
      v_result := 'not_authorised';
      v_reply := case when v_sw then 'Samahani, huwezi kufanya hatua hii kwa SMS. Jibu MAJI kujua hali ya maji.'
                      else 'Sorry, you cannot do this by SMS. Reply WATER for the water status.' end;
    elsif v_inc.id is null then
      v_result := 'no_incident_context';
      v_reply := case when v_sw then 'Hakuna tahadhari ya kujibu sasa.' else 'There is no alert to reply to right now.' end;
    elsif v_whole = '1' then
      v_result := public._acknowledge(v_inc.id, p_profile, p_channel);
      v_reply := case when v_result = 'ok'
        then case when v_sw then format('%s imepokelewa. Asante.', v_inc.reference)
                  else format('%s acknowledged. Thank you.', v_inc.reference) end
        else case when v_sw then format('%s: hatua haikufanyika (%s).', v_inc.reference, v_result)
                  else format('%s: no change (%s).', v_inc.reference, v_result) end end;
    elsif v_whole = '2' then
      if v_role = 'technician' then
        v_tech := p_profile;
      else
        select m.user_id into v_tech from public.site_members m join public.profiles p on p.id = m.user_id
          where m.site_id = v_inc.site_id and m.role = 'technician' and p.account_status = 'active'
          order by m.created_at limit 1;
      end if;
      v_result := case when v_tech is null then 'no_technician' else public._assign(v_inc.id, p_profile, v_tech, p_channel) end;
      v_reply := case when v_result = 'ok'
        then case when v_sw then format('%s amepewa fundi %s.', v_inc.reference, (select full_name from public.profiles where id = v_tech))
                  else format('%s assigned to %s.', v_inc.reference, (select full_name from public.profiles where id = v_tech)) end
        else case when v_sw then format('%s: hatua haikufanyika (%s).', v_inc.reference, v_result)
                  else format('%s: no change (%s).', v_inc.reference, v_result) end end;
    elsif v_whole = '3' then
      if v_inc.status = 'closed' then
        v_result := 'already_closed';
        v_reply := case when v_sw then format('%s tayari imefungwa.', v_inc.reference)
                        else format('%s is already closed.', v_inc.reference) end;
      elsif v_inc.status <> 'recovered' then
        v_result := 'recovery_not_verified';
        v_reply := case when v_sw then format('%s haiwezi kufungwa bado: maji hayajarejea. Fundi athibitishe kwanza.', v_inc.reference)
                        else format('%s cannot be closed yet: flow is not restored. A technician must verify recovery first.', v_inc.reference) end;
      elsif v_role = 'technician' then
        v_result := 'not_authorised';
        v_reply := case when v_sw then format('%s: mwendeshaji atafunga tukio hili.', v_inc.reference)
                        else format('%s: the operator will close this incident.', v_inc.reference) end;
      else
        v_result := 'confirmation_requested';
        v_awaiting := 'close_incident';
        v_reply := case when v_sw then format('Thibitisha kufunga %s? Jibu NDIYO kufunga.', v_inc.reference)
                        else format('Confirm closing %s? Reply YES to close.', v_inc.reference) end;
        perform public._audit(p_profile, p_channel, v_inc.site_id, 'incident', v_inc.id, 'close_requested');
      end if;
    else  -- YES / NDIYO
      select * into v_last_out from public.sms_messages
        where profile_id = p_profile and direction = 'outbound' and incident_id = v_inc.id
        order by created_at desc limit 1;
      if v_last_out.awaiting_confirmation = 'close_incident' and v_last_out.created_at > now() - interval '30 minutes' then
        v_result := public._close(v_inc.id, p_profile, 'fault_repaired', 'Closure confirmed by reply', p_channel);
        update public.sms_messages set awaiting_confirmation = null where id = v_last_out.id;
        v_reply := case when v_result = 'ok'
          then case when v_sw then format('%s imefungwa. Asante.', v_inc.reference)
                    else format('%s closed. Thank you.', v_inc.reference) end
          else case when v_sw then format('%s: haikufungwa (%s).', v_inc.reference, v_result)
                    else format('%s: not closed (%s).', v_inc.reference, v_result) end end;
      else
        v_result := 'nothing_to_confirm';
        v_reply := case when v_sw then 'Hakuna cha kuthibitisha.' else 'Nothing to confirm.' end;
      end if;
    end if;
    if v_result = 'ok' and v_whole in ('1', '2') then
      update public.notifications set acknowledged_at = coalesce(acknowledged_at, now())
        where incident_id = v_inc.id and recipient_profile_id = p_profile;
    end if;
  elsif v_whole in ('STOP PUMP', 'ZIMA PAMPU') then
    if p_profile is null or v_role is null or v_role not in ('operator', 'technician', 'admin') then
      v_result := 'not_authorised';
      v_reply := case when v_sw then 'Samahani, huwezi kuomba kuzima pampu kwa SMS.'
                      else 'Sorry, you cannot request a pump stop by SMS.' end;
    else
      v_result := 'confirmation_requested';
      v_awaiting := 'stop_pump';
      v_reply := case when v_sw then format('Thibitisha ombi la kuzima pampu katika %s? Jibu NDIYO.', v_site_name)
                      else format('Confirm a request to stop the pump at %s? Reply YES.', v_site_name) end;
    end if;
  elsif v_whole in ('WATER', 'MAJI', 'STATUS', 'HALI') then
    select case
      when exists (select 1 from public.incidents i where i.site_id = p_site and i.status in ('open', 'acknowledged', 'assigned')
                   and i.severity = 'needs_attention') then 'problem'
      when exists (select 1 from public.incidents i where i.site_id = p_site and i.status in ('open', 'acknowledged', 'assigned'))
        then 'check'
      else 'normal' end into v_status;
    v_result := 'water_status';
    v_reply := case v_status
      when 'normal' then case when v_sw then format('Maji katika %s: huduma iko kawaida.', v_site_name)
                              else format('Water at %s: service is normal.', v_site_name) end
      when 'check' then case when v_sw then format('Maji katika %s: kuna ukaguzi unaoendelea; huduma inaendelea.', v_site_name)
                             else format('Water at %s: a check is under way; service continues.', v_site_name) end
      else case when v_sw then format('Maji katika %s: kuna tatizo linalorekebishwa. Tutakujulisha likiisha.', v_site_name)
                else format('Water at %s: a problem is being fixed. We will tell you when it is over.', v_site_name) end end;
  elsif v_cmd in ('FAULT', 'TATIZO', 'PROBLEM', 'REPORT') then
    v_report := public._report_problem(p_profile, v_sender, p_site, 'other', coalesce(v_rest, v_text), p_channel);
    v_result := coalesce(v_report ->> 'result', v_report ->> 'error');
    update public.sms_messages set incident_id = (v_report ->> 'incident_id')::uuid where id = v_inbound;
    v_reply := case when v_sw then format('Asante. Ripoti %s imepokelewa; timu itaikagua.', v_report ->> 'reference')
                    else format('Thank you. Report %s received; the team will check it.', v_report ->> 'reference') end;
  elsif v_cmd in ('HELP', 'MSAADA') then
    perform public._notify('help_request', p_site, 'sms_messages', v_inbound, p_incident,
      jsonb_build_object('sender', v_sender, 'site', v_site_name, 'text', coalesce(v_rest, '-')),
      array['operator', 'committee'], p_profile, 'warning');
    v_result := 'help_requested';
    v_reply := case when v_sw then 'Asante. Ombi lako la msaada limetumwa kwa mwendeshaji.'
                    else 'Thank you. Your request for help has been sent to the operator.' end;
  elsif v_whole in ('STOP', 'ACHA') then
    if p_contact is not null then
      update public.community_contacts set opted_out_at = now() where id = p_contact;
      perform public._audit(null, p_channel, p_site, 'community_contacts', p_contact, 'opted_out');
      v_result := 'opted_out';
      -- The confirmation goes out before the opt-out takes effect for future messages.
      insert into public.sms_messages (site_id, contact_id, direction, channel, phone_masked, body, status, is_simulated)
      select p_site, p_contact, 'outbound', 'sms', c.phone_masked,
        case when v_sw then 'Umeondolewa kwenye ujumbe wa AquaSentinel. Asante.' else 'You will no longer receive AquaSentinel messages. Thank you.' end,
        case when s.is_simulated then 'sent'::public.sms_status else 'queued'::public.sms_status end, s.is_simulated
      from public.community_contacts c join public.sites s on s.id = c.site_id where c.id = p_contact;
      return jsonb_build_object('ok', true, 'result', v_result);
    end if;
    v_result := 'staff_cannot_opt_out';
    v_reply := case when v_sw then 'Ujumbe wa kazi hauwezi kusimamishwa kwa SMS. Wasiliana na msimamizi.'
                    else 'Work alerts cannot be stopped by SMS. Please ask your administrator.' end;
  else
    perform public._notify('message_received', p_site, 'sms_messages', v_inbound, p_incident,
      jsonb_build_object('sender', v_sender, 'site', v_site_name, 'text', v_text),
      array['operator', 'committee', 'admin'], p_profile);
    v_result := 'message_received';
    v_reply := case when v_sw then 'Asante, ujumbe wako umepokelewa.' else 'Thank you, your message was received.' end;
  end if;

  perform public._notify('reply', p_site, 'sms_messages', v_inbound, coalesce(p_incident, (v_report ->> 'incident_id')::uuid),
    jsonb_build_object('text', v_reply), array[]::text[], null, 'info', p_profile, p_contact, v_awaiting,
    -- An app reply is answered in the app only; an SMS reply is answered by SMS.
    case when p_channel = 'sms' then 'sms' else 'app' end);
  return jsonb_build_object('ok', v_result in ('ok', 'water_status', 'created', 'added_to_existing', 'help_requested',
    'message_received', 'confirmation_requested'), 'result', v_result, 'reply', v_reply,
    'incident', coalesce(v_inc.reference, v_report ->> 'reference'));
end;
$function$;

-- One read for the incident page ---------------------------------------------------------------------------------
-- Scoped like the dashboards: members of the water system, the Super administrator and linked organisations. County
-- oversight gets the incident, readings and automated actions, but no names, photos or message figures.
create function public.incident_detail(p_reference text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_inc public.incidents;
  v_access text;
  v_personal boolean;
  v_end timestamptz;
  v_from timestamptz;
  v_loss double precision;
  v_rule public.alert_rules;
begin
  if not public._is_active_account() then return jsonb_build_object('error', 'not_authorised'); end if;
  select * into v_inc from public.incidents
  where reference = upper(btrim(p_reference)) or id::text = lower(btrim(p_reference));
  if v_inc.id is null then return jsonb_build_object('error', 'not_found'); end if;
  v_access := coalesce(public.site_role(v_inc.site_id)::text, public._oversight_access(v_inc.site_id));
  if v_access is null then return jsonb_build_object('error', 'not_found'); end if;
  v_personal := v_access <> 'county';
  select * into v_rule from public.alert_rules where id = v_inc.rule_id;
  v_end := coalesce(v_inc.closed_at, now());
  v_from := greatest(v_inc.detected_at - interval '90 minutes', v_end - interval '12 hours');

  -- Estimated water lost for a suspected leak: pumped minus arrived, over time, from detection until recovery.
  if v_rule.condition = 'flow_imbalance' then
    select sum(x.lost_m3_h * least(extract(epoch from (x.next_at - x.at)) / 3600.0, 0.25)) * 1000 into v_loss
    from (
      select f.measured_at as at, greatest(0, f.value - o.value) as lost_m3_h,
             coalesce(lead(f.measured_at) over (order by f.measured_at), f.measured_at + interval '5 minutes') as next_at
      from public.readings f
      join public.readings o on o.device_id = f.device_id and o.seq = f.seq and o.measured_at = f.measured_at and o.metric = 'outlet_flow'
      where f.site_id = v_inc.site_id and f.metric = 'flow_rate'
        and f.measured_at >= coalesce((v_inc.evidence ->> 'window_start')::timestamptz, v_inc.detected_at)
        and f.measured_at <= coalesce(v_inc.recovered_at, v_end)) x;
  end if;

  return jsonb_build_object(
    'access', v_access,
    'personal', v_personal,
    'role', public.site_role(v_inc.site_id),
    'incident', jsonb_build_object('id', v_inc.id, 'reference', v_inc.reference, 'title', v_inc.title,
      'severity', v_inc.severity, 'status', v_inc.status, 'evidence', v_inc.evidence, 'detected_at', v_inc.detected_at,
      'acknowledged_at', v_inc.acknowledged_at, 'assigned_at', v_inc.assigned_at, 'recovered_at', v_inc.recovered_at,
      'recovery_method', v_inc.recovery_method, 'closed_at', v_inc.closed_at, 'outcome', v_inc.outcome,
      'diagnosis', v_inc.diagnosis, 'diagnosis_status', v_inc.diagnosis_status, 'action_taken', v_inc.action_taken,
      'repair_cost_kes', v_inc.repair_cost_kes, 'close_reason', v_inc.close_reason, 'is_simulated', v_inc.is_simulated,
      'assigned_to', case when v_personal then v_inc.assigned_to end,
      'assignee', case when v_personal then (select full_name from public.profiles where id = v_inc.assigned_to) end),
    'rule', jsonb_build_object('condition', v_rule.condition, 'metric', v_rule.metric, 'threshold', v_rule.threshold,
      'sustain_minutes', v_rule.sustain_minutes, 'suspected_cause', v_rule.suspected_cause,
      'recommended_action', v_rule.recommended_action, 'explanation', v_rule.explanation),
    'asset', (select jsonb_build_object('id', a.id, 'kind', a.kind, 'name', a.name) from public.assets a
              where a.id = coalesce(v_inc.asset_id, v_rule.asset_id)),
    'site', (select jsonb_build_object('id', s.id, 'name', s.name, 'location', s.location, 'timezone', s.timezone,
               'is_simulated', s.is_simulated, 'latitude', s.latitude, 'longitude', s.longitude,
               'location_source', s.location_source) from public.sites s where s.id = v_inc.site_id),
    'assets', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'name', a.name) order by a.created_at)
               from public.assets a where a.site_id = v_inc.site_id), '[]'),
    'series', coalesce((select jsonb_agg(jsonb_build_object('at', r.measured_at, 'metric', r.metric, 'value', r.value)
               order by r.measured_at)
               from public.readings r where r.site_id = v_inc.site_id
                 and r.metric in ('flow_rate', 'outlet_flow', 'pressure', 'tank_level', 'pump_running')
                 and r.measured_at between v_from and v_end), '[]'),
    'latest', coalesce((select jsonb_agg(jsonb_build_object('metric', l.metric, 'value', l.value, 'unit', l.unit,
               'measured_at', l.measured_at, 'source', l.source))
               from (select distinct on (r.metric) r.metric, r.value, r.unit, r.measured_at, r.source from public.readings r
                     where r.site_id = v_inc.site_id and r.measured_at > now() - interval '1 day'
                     order by r.metric, r.measured_at desc, r.id desc) l), '[]'),
    'baseline', (select jsonb_object_agg(b.metric, b.avg) from (
               select r.metric, round(avg(r.value)::numeric, 2) as avg from public.readings r
               where r.site_id = v_inc.site_id and r.metric in ('pressure', 'flow_rate', 'outlet_flow')
                 and r.measured_at between v_inc.detected_at - interval '3 hours' and v_inc.detected_at - interval '20 minutes'
                 and exists (select 1 from public.readings p where p.device_id = r.device_id and p.seq = r.seq and p.measured_at = r.measured_at
                             and p.metric = 'pump_running' and p.value = 1)
               group by r.metric) b),
    'water_loss_litres', case when v_loss is null then null else round(v_loss) end,
    'controls', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'action', c.action, 'origin', c.origin,
               'channel', c.channel, 'status', c.status, 'controller', c.controller, 'reason', c.reason,
               'requested_at', c.requested_at, 'confirmed_at', c.confirmed_at, 'result_note', c.result_note,
               'requested_by', case when v_personal then (select full_name from public.profiles where id = c.requested_by) end)
               order by c.requested_at)
               from public.control_requests c where c.incident_id = v_inc.id), '[]'),
    'evidence', case when v_personal then coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'path', e.object_path,
               'caption', e.caption, 'created_at', e.created_at,
               'by', (select full_name from public.profiles where id = e.uploaded_by)) order by e.created_at)
               from public.incident_evidence e where e.incident_id = v_inc.id), '[]') else '[]'::jsonb end,
    'notifications', case when v_personal then (select jsonb_build_object(
               'people', count(distinct n.recipient_profile_id),
               'contacts', count(distinct n.recipient_contact_id),
               'read', count(*) filter (where n.read_at is not null),
               'acknowledged', count(*) filter (where n.acknowledged_at is not null),
               'first_at', min(n.created_at),
               'sms', (select jsonb_build_object(
                  'delivered', count(*) filter (where m.status = 'delivered'),
                  'sent', count(*) filter (where m.status = 'sent'),
                  'queued', count(*) filter (where m.status = 'queued'),
                  'failed', count(*) filter (where m.status in ('failed', 'rejected')))
                  from public.sms_messages m where m.incident_id = v_inc.id and m.direction = 'outbound' and m.channel = 'sms'))
               from public.notifications n where n.incident_id = v_inc.id) end,
    'timeline', coalesce((select jsonb_agg(jsonb_build_object('at', t.occurred_at, 'action', t.action, 'channel', t.channel,
               'details', case when v_personal then t.details else '{}'::jsonb end, 'actor', case when v_personal then t.actor_name end) order by t.occurred_at, t.id)
               from public.incident_timeline t where t.incident_id = v_inc.id), '[]'),
    'generated_at', now());
end;
$$;

-- Grants (new functions get none by default) ---------------------------------------------------------------------
revoke all on function public._evidence_visible(uuid), public._evidence_writer(uuid), public._evidence_path_site(text),
  public._control_request(uuid, uuid, public.control_action, text, public.action_channel, uuid, text),
  public._control_controller_tick(), public.incident_evidence_add(uuid, text, text),
  public.control_request(uuid, uuid, text, text), public.incident_detail(text) from public, anon;
grant execute on function public._evidence_visible(uuid), public._evidence_writer(uuid), public._evidence_path_site(text),
  public.incident_evidence_add(uuid, text, text), public.control_request(uuid, uuid, text, text),
  public.incident_detail(text) to authenticated;

-- Realtime: the incident page updates live.
alter publication supabase_realtime add table public.control_requests, public.incident_evidence;

-- The controller check runs every minute (cheap when nothing waits).
select cron.schedule('aquasentinel-controller', '* * * * *', 'select public._control_controller_tick()');

-- Demonstration: a leak rule on simulated sites only, for the rising main (thresholds in m³/h; readings every 5 min).
insert into public.alert_rules (site_id, name, name_sw, explanation, metric, condition, threshold, sustain_minutes,
  severity, suspected_cause, recommended_action, problem_reference, category, asset_id)
select s.id, 'Suspected pipeline leak', 'Inashukiwa bomba linavuja',
  'Water pumped in is at least 3 m³/h more than the water reaching storage for 10 minutes while the pump runs.',
  'outlet_flow', 'flow_imbalance', 3, 10, 'needs_attention',
  'Water is leaving the pump but not reaching storage: a leak or burst on the rising main.',
  'The pump is asked to stop. Inspect the rising main, repair the leak, record the repair, then restart the pump.',
  'IFSL brief §3.2: ageing pipelines and inefficient conveyance',
  (select category from public.alert_rules r where r.site_id = s.id and r.condition = 'pump_on_low_flow' limit 1),
  (select a.id from public.assets a where a.site_id = s.id and a.kind = 'pipeline' order by a.created_at limit 1)
from public.sites s
where s.is_simulated
  and not exists (select 1 from public.alert_rules r where r.site_id = s.id and r.condition = 'flow_imbalance');
