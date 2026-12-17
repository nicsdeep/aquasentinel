-- Farmer (customer) access, automatic pump stop when the tank is full, and missing incident alerts
-- (owner's request, 17 Dec 2026). Expand-only: new columns, widened checks, new functions and triggers, two
-- redefinitions (_notify gains the customer audience; admin_list_users reports customer accounts). No new table.
--
-- 1. A customer (household or farm) may have their own sign-in account: customers.profile_id. Farmers are NOT site
--    members: they read only their own customer record, meter, readings, bills and payments, plus their water system's
--    sensor readings (tank level, pump state; no personal data), and their own notifications.
-- 2. Automatic pump control (demonstration sites only, sites.auto_pump_control): a tank at 95% or more asks the local
--    controller to stop the pump; once the tank is down to 40% after such a stop, it asks for a restart. AquaSentinel
--    still only REQUESTS: the controller confirms (simulated on demonstration sites). It never restarts a pump that a
--    person or a leak stopped, and _control_request still refuses a restart into an unrepaired leak.
--    Real sites stay off: real remote actuation is not approved (PROJECT_RULES §5).
-- 3. Farmers are told in the app, by SMS and push when the controller confirms an automatic stop or restart.
-- 4. "Repair recorded" now alerts administrators and the owner/operator (it was the one incident stage without one).

-- 1. Farmer accounts ---------------------------------------------------------------------------------------------------
alter table public.customers add column profile_id uuid unique references public.profiles (id) on delete set null;
comment on column public.customers.profile_id is
  'The customer''s own sign-in account (farmer or household), if any. Linked by a platform administrator; audited.';

create function public._my_customer_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select c.id from public.customers c
  where c.profile_id = (select auth.uid()) and c.status = 'active' and public._is_active_account();
$$;

create function public._my_customer_sites() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select c.site_id from public.customers c
  where c.profile_id = (select auth.uid()) and c.status = 'active' and public._is_active_account();
$$;

create policy "Customers read their own record" on public.customers for select to authenticated
  using (id in (select public._my_customer_ids()));
create policy "Customers read their own meters" on public.meters for select to authenticated
  using (customer_id in (select public._my_customer_ids()));
create policy "Customers read their own meter readings" on public.meter_readings for select to authenticated
  using (meter_id in (select m.id from public.meters m where m.customer_id in (select public._my_customer_ids())));
create policy "Customers read their own bills" on public.bills for select to authenticated
  using (customer_id in (select public._my_customer_ids()));
create policy "Customers read their own payments" on public.payments for select to authenticated
  using (customer_id in (select public._my_customer_ids()));
-- Water-system sensor readings (tank, pump, flow) of the customer's own system: no personal data in them.
create policy "Customers read their water system's readings" on public.readings for select to authenticated
  using (site_id in (select public._my_customer_sites()));

-- Link or unlink a customer's sign-in account (platform administrator, recent code, audited). The account itself is
-- created by the server route with the secret key (as in Users), never here.
create function public.admin_customer_link(p_customer uuid, p_profile uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_c public.customers;
begin
  if not public._is_platform_admin() then return 'not_authorised'; end if;
  if not public._recent_otp_sign_in() then return 'reauth_required'; end if;
  select * into v_c from public.customers where id = p_customer for update;
  if v_c.id is null then return 'not_found'; end if;
  if p_profile is not null then
    if not exists (select 1 from public.profiles where id = p_profile and account_status = 'active') then return 'invalid_account'; end if;
    if exists (select 1 from public.customers where profile_id = p_profile and id <> p_customer) then return 'account_in_use'; end if;
    if exists (select 1 from public.site_members where user_id = p_profile) then return 'account_is_staff'; end if;
  end if;
  update public.customers set profile_id = p_profile where id = p_customer;
  perform public._audit((select auth.uid()), 'web', v_c.site_id, 'customer', p_customer,
    case when p_profile is null then 'customer_account_unlinked' else 'customer_account_linked' end,
    jsonb_build_object('before', v_c.profile_id, 'after', p_profile));
  return 'ok';
end;
$$;

-- 2. Notifications reach customers with an account ---------------------------------------------------------------------
alter table public.notifications drop constraint if exists notifications_audience_check;
alter table public.notifications add constraint notifications_audience_check
  check (audience in ('admin', 'operator', 'committee', 'technician', 'community', 'customer'));
alter table public.notification_templates drop constraint if exists notification_templates_audience_check;
alter table public.notification_templates add constraint notification_templates_audience_check
  check (audience in ('admin', 'operator', 'technician', 'community', 'customer'));

-- Copied from 20261216232058_notifications.sql; changes: the "customer" audience (profiles linked to an active
-- customer of the site) and no fallback to staff wording for customers.
CREATE OR REPLACE FUNCTION public._notify(
  p_event_type text,
  p_site uuid,
  p_entity text,
  p_entity_id uuid,
  p_incident uuid,
  p_data jsonb,
  p_audiences text[],
  p_actor uuid default null,
  p_severity text default 'info',
  p_only_profile uuid default null,
  p_only_contact uuid default null,
  p_awaiting text default null,
  p_reply_channel text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_event uuid := gen_random_uuid();
  v_tech uuid := nullif(p_data ->> 'technician_id', '')::uuid;
  r record;
  t public.notification_templates;
  v_channels text[];
  v_has_push boolean;
  v_id uuid;
  v_title text;
  v_body text;
  v_count int := 0;
  v_key text;
begin
  for r in
    -- People with an account, by role. Single recipient when p_only_profile is given (replies).
    select p.id as profile_id, null::uuid as contact_id, p.locale,
      case m.role when 'admin' then 'admin' when 'operator' then 'operator' when 'committee' then 'committee'
                  else 'technician' end as audience
    from public.site_members m join public.profiles p on p.id = m.user_id
    where m.site_id = p_site and p.account_status = 'active'
      and (p_only_contact is null)
      and (case when p_only_profile is not null then p.id = p_only_profile
           else (p_actor is null or p.id <> p_actor)
                and (m.role::text = any (p_audiences))
                and (m.role <> 'technician' or v_tech is null or p.id = v_tech) end)
    union all
    -- Customers (farmers, households) with their own account on this water system (17 Dec 2026).
    select p.id, null::uuid, p.locale, 'customer'
    from public.customers c join public.profiles p on p.id = c.profile_id
    where c.site_id = p_site and c.status = 'active' and p.account_status = 'active'
      and p_only_contact is null and p_only_profile is null
      and 'customer' = any (p_audiences) and (p_actor is null or p.id <> p_actor)
    union all
    select null, c.id, c.locale, 'community'
    from public.community_contacts c
    where c.site_id = p_site and c.opted_out_at is null
      and (case when p_only_contact is not null then c.id = p_only_contact
           else p_only_profile is null and 'community' = any (p_audiences) end)
  loop
    -- Wording: the recipient's own audience and language first; committee uses the operator wording. Staff with no
    -- wording of their own for this event (the caller chose them) get the operator wording; customers and community
    -- contacts only ever get their own wording.
    t := null;
    select * into t from public.notification_templates nt
      where nt.event_type = p_event_type
        and nt.audience in (case r.audience when 'committee' then 'operator' else r.audience end,
                            case when r.audience not in ('community', 'customer') then 'operator' end)
      order by (nt.audience = case r.audience when 'committee' then 'operator' else r.audience end) desc,
               (nt.locale = r.locale) desc
      limit 1;
    continue when t.event_type is null;

    v_has_push := r.profile_id is not null and 'push' = any (t.channels)
      and exists (select 1 from public.push_subscriptions s where s.profile_id = r.profile_id);
    v_channels := array(select c from unnest(t.channels) c
                        where c <> 'push' or v_has_push);
    if r.contact_id is not null then v_channels := array['sms']; end if;
    if p_reply_channel = 'app' then v_channels := array['inapp']; v_has_push := false; end if;
    v_title := left(public._render(t.title, p_data, r.locale), 120);
    v_body := left(public._render(t.body, p_data, r.locale), 480);
    v_key := p_event_type || ':' || coalesce(p_entity_id, v_event)::text || ':' || coalesce(p_data ->> 'dedupe', '')
      || ':' || coalesce(r.profile_id, r.contact_id)::text;

    v_id := null;
    insert into public.notifications (event_id, event_type, site_id, entity, entity_id, incident_id,
      recipient_profile_id, recipient_contact_id, audience, locale, severity, title, body, channels, push_status,
      dedupe_key, created_by)
    values (v_event, p_event_type, p_site, p_entity, p_entity_id, p_incident, r.profile_id, r.contact_id, r.audience,
      r.locale, p_severity, v_title, v_body, v_channels,
      case when v_has_push then 'pending' else 'none' end, v_key, p_actor)
    on conflict (dedupe_key) do nothing
    returning id into v_id;
    continue when v_id is null;  -- already notified: never send twice
    v_count := v_count + 1;
    if p_reply_channel = 'app' then
      perform public._queue_sms(p_site, p_incident, v_id, r.profile_id, null, v_body, p_awaiting, 'app');
    elsif 'sms' = any (v_channels) then
      perform public._queue_sms(p_site, p_incident, v_id, r.profile_id, r.contact_id, v_body, p_awaiting);
    end if;
  end loop;

  if v_count > 0 then
    perform public._audit(p_actor, 'system', p_site, coalesce(p_entity, 'notification'), coalesce(p_entity_id, v_event), 'notified',
      jsonb_build_object('event_type', p_event_type, 'event_id', v_event, 'recipients', v_count));
    return v_event;
  end if;
  return null;
end;
$$;

-- 3. Automatic pump control on a full tank (demonstration sites only) --------------------------------------------------
alter table public.sites add column auto_pump_control boolean not null default false;
comment on column public.sites.auto_pump_control is
  'Ask the local controller to stop the pump when the tank is full (95%) and to restart it at 40% after such a stop. '
  'On only where a controller can confirm (demonstration sites, simulated controller); real remote actuation is not approved.';
update public.sites set auto_pump_control = true where is_simulated;

alter table public.control_requests drop constraint if exists control_requests_origin_check;
alter table public.control_requests add constraint control_requests_origin_check
  check (origin in ('protective', 'manual', 'automatic'));

-- A leak's protective stop joins a waiting full-tank stop instead of being refused as a duplicate.
-- Copied from 20261217050100_incidents_v2.sql; change: the adoption step before the duplicate check.
create or replace function public._control_request(p_site uuid, p_incident uuid, p_action public.control_action, p_origin text,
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
  -- A protective stop for an incident adopts a waiting stop that was not made for an incident (a full-tank stop):
  -- the one request then belongs to the incident, so its page shows the stop and the controller's answer.
  if p_incident is not null then
    update public.control_requests set incident_id = p_incident,
        origin = case when p_origin = 'protective' then 'protective' else origin end,
        reason = case when p_origin = 'protective' then left(p_reason, 300) else reason end
      where site_id = p_site and action = p_action and status = 'awaiting_controller' and incident_id is null
      returning id into v_id;
    if v_id is not null then
      perform public._audit(p_actor, p_channel, p_site, 'incident', p_incident, 'control_requested',
        jsonb_build_object('action', p_action, 'origin', p_origin, 'request', v_id, 'reason', p_reason,
          'simulated_controller', v_sim, 'joined_waiting_request', true));
      return jsonb_build_object('result', 'ok', 'id', v_id);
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

create function public._tank_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_last public.control_requests;
begin
  if not coalesce((select auto_pump_control from public.sites where id = new.site_id), false) then return null; end if;
  begin
    if new.value >= 95 then
      perform public._control_request(new.site_id, null, 'stop_pump', 'automatic', 'system', null,
        format('Tank full (%s%%): automatic stop so no water is wasted.', round(new.value::numeric)));
    elsif new.value <= 40 then
      -- Restart only after AquaSentinel's own full-tank stop, never after a person's or a protective stop.
      select * into v_last from public.control_requests
        where site_id = new.site_id and status = 'confirmed' order by confirmed_at desc limit 1;
      if v_last.origin = 'automatic' and v_last.action = 'stop_pump' then
        perform public._control_request(new.site_id, null, 'start_pump', 'automatic', 'system', null,
          format('Tank down to %s%%: automatic restart after a full-tank stop.', round(new.value::numeric)));
      end if;
    end if;
  exception when others then
    -- A guard problem must never lose a reading.
    raise warning 'tank guard skipped: %', sqlerrm;
  end;
  return null;
end;
$$;
create trigger readings_tank_guard after insert on public.readings
  for each row when (new.metric = 'tank_level') execute function public._tank_guard();

create function public._control_confirmed_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_level numeric;
begin
  select round(value::numeric) into v_level from public.readings
    where site_id = new.site_id and metric = 'tank_level' order by measured_at desc, id desc limit 1;
  perform public._notify(case when new.action = 'stop_pump' then 'pump_auto_stopped' else 'pump_auto_started' end,
    new.site_id, 'control_requests', new.id, null,
    jsonb_build_object('site', (select name from public.sites where id = new.site_id), 'level', coalesce(v_level::text, '-')),
    array['customer'], null, 'info');
  return null;
end;
$$;
create trigger control_requests_automatic_notify after update of status on public.control_requests
  for each row when (new.status = 'confirmed' and old.status is distinct from 'confirmed' and new.origin = 'automatic')
  execute function public._control_confirmed_notify();

insert into public.notification_templates (event_type, audience, locale, title, body, channels, description) values
  ('pump_auto_stopped', 'customer', 'en', 'Tank full: pump stopped at {site}',
   E'AquaSentinel: The tank at {site} is full ({level}%). The pump stopped automatically so no water is wasted. Water still flows from the tank.',
   array['inapp', 'sms', 'push'], 'The tank filled and the controller confirmed an automatic pump stop, for customers with an account.'),
  ('pump_auto_stopped', 'customer', 'sw', 'Tangi limejaa: pampu imezimwa {site}',
   E'AquaSentinel: Tangi la {site} limejaa ({level}%). Pampu imezimwa kiotomatiki ili maji yasipotee. Maji yanaendelea kutoka tangini.',
   array['inapp', 'sms', 'push'], 'The tank filled and the controller confirmed an automatic pump stop, for customers with an account.'),
  ('pump_auto_started', 'customer', 'en', 'Pump restarted at {site}',
   E'AquaSentinel: The tank at {site} is down to {level}%. The pump restarted automatically to refill it.',
   array['inapp', 'sms', 'push'], 'The controller confirmed an automatic restart after a full-tank stop, for customers with an account.'),
  ('pump_auto_started', 'customer', 'sw', 'Pampu imewashwa {site}',
   E'AquaSentinel: Tangi la {site} limeshuka hadi {level}%. Pampu imewashwa tena kiotomatiki kulijaza.',
   array['inapp', 'sms', 'push'], 'The controller confirmed an automatic restart after a full-tank stop, for customers with an account.')
on conflict do nothing;

-- Demonstration input gains "tank_full": the tank reads 96% while the pump runs (SIMULATED sites only). The guard then
-- asks the simulated controller to stop the pump; nothing else is shifted.
-- Copied from 20261217050100_incidents_v2.sql; change: the tank_full scenario.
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
  if p_scenario not in ('pump_fault', 'pipeline_leak', 'recovery', 'tank_full') then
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

-- 4. "Repair recorded" alerts the people responsible (the one incident stage that told nobody) ------------------------
create function public._repair_recorded_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public._notify('repair_recorded', new.site_id, 'incidents', new.id, new.id,
    public._incident_data(new.id) || jsonb_build_object('repair', left(new.action_taken, 160)),
    array['admin', 'operator'], (select auth.uid()), 'info');
  return null;
end;
$$;
create trigger incidents_repair_recorded_notify after update of action_taken on public.incidents
  for each row when (old.action_taken is null and new.action_taken is not null)
  execute function public._repair_recorded_notify();

insert into public.notification_templates (event_type, audience, locale, title, body, channels, description) values
  ('repair_recorded', 'admin', 'en', 'Repair recorded: {reference}',
   E'AquaSentinel {reference}\nSite: {site}\nRepair recorded: {repair}\nNext: restart the pump and confirm water is flowing.',
   array['inapp', 'sms', 'push'], 'A technician recorded the repair of an incident, for administrators.'),
  ('repair_recorded', 'admin', 'sw', 'Matengenezo yamerekodiwa: {reference}',
   E'AquaSentinel {reference}\nEneo: {site}\nMatengenezo: {repair}\nKinachofuata: washa pampu na uthibitishe maji yanatiririka.',
   array['inapp', 'sms', 'push'], 'A technician recorded the repair of an incident, for administrators.'),
  ('repair_recorded', 'operator', 'en', 'Repair recorded: {reference}',
   E'AquaSentinel {reference}\nSite: {site}\nRepair recorded: {repair}\nNext: restart the pump and confirm water is flowing.',
   array['inapp', 'sms', 'push'], 'A technician recorded the repair of an incident, for the owner/operator.'),
  ('repair_recorded', 'operator', 'sw', 'Matengenezo yamerekodiwa: {reference}',
   E'AquaSentinel {reference}\nEneo: {site}\nMatengenezo: {repair}\nKinachofuata: washa pampu na uthibitishe maji yanatiririka.',
   array['inapp', 'sms', 'push'], 'A technician recorded the repair of an incident, for the owner/operator.')
on conflict do nothing;

-- 5. The farmer's home and report: one read for the screen and the PDF ---------------------------------------------------
-- The caller's own customer record, or (p_customer) one a provider may manage (View as a farmer). No other customer's
-- data, no staff names; incidents appear only as service events.
create function public.farmer_home(p_customer uuid default null, p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.customers;
  v_meter uuid;
  v_days int := least(greatest(coalesce(p_days, 30), 1), 92);
  v_from timestamptz;
  v_tz text;
begin
  if not public._is_active_account() then return null; end if;
  if p_customer is null then
    select * into c from public.customers where profile_id = (select auth.uid()) and status = 'active' order by created_at limit 1;
  else
    select * into c from public.customers where id = p_customer;
    if c.id is null or (c.profile_id is distinct from (select auth.uid()) and not public._can_manage_site(c.site_id)) then
      return null;
    end if;
  end if;
  if c.id is null then return jsonb_build_object('customer', null); end if;
  select timezone into v_tz from public.sites where id = c.site_id;
  v_from := date_trunc('day', now() at time zone v_tz) at time zone v_tz - make_interval(days => v_days - 1);
  select id into v_meter from public.meters where customer_id = c.id and status <> 'removed' order by installed_on desc limit 1;

  return jsonb_build_object(
    'customer', jsonb_build_object('id', c.id, 'name', c.full_name, 'account_no', c.account_no, 'kind', c.kind,
      'zone', c.zone, 'has_account', c.profile_id is not null, 'is_simulated', c.is_simulated),
    'site', (select jsonb_build_object('id', s.site_id, 'name', s.name, 'location', s.location, 'timezone', s.timezone,
        'status', s.status, 'last_reading_at', s.last_reading_at, 'is_simulated', s.is_simulated,
        'auto_pump_control', (select auto_pump_control from public.sites where id = s.site_id))
      from public.site_status s where s.site_id = c.site_id),
    'latest', coalesce((select jsonb_object_agg(l.metric, jsonb_build_object('value', l.value, 'at', l.measured_at))
      from public.latest_readings l where l.site_id = c.site_id
        and l.metric in ('tank_level', 'pump_running', 'flow_rate', 'outlet_flow')), '{}'),
    'meter', (select jsonb_build_object('serial', ms.serial, 'latest_m3', ms.latest_m3, 'latest_at', ms.latest_at,
        'today_m3', ms.today_m3, 'avg_daily_m3', ms.avg_daily_m3, 'usage_status', ms.usage_status)
      from public.meter_status ms where ms.meter_id = v_meter),
    'usage', coalesce((select jsonb_agg(jsonb_build_object('day', d::date,
        'm3', round(greatest(coalesce(public._meter_at(v_meter, (d + interval '1 day') at time zone v_tz)
                               - public._meter_at(v_meter, d at time zone v_tz), 0), 0), 3)) order by d)
      from generate_series((v_from at time zone v_tz), (now() at time zone v_tz), interval '1 day') d
      where v_meter is not null), '[]'),
    'bill', (select jsonb_build_object('number', b.number, 'period_start', b.period_start, 'usage_m3', b.usage_m3,
        'amount_kes', b.amount_kes, 'paid_kes', b.paid_kes, 'status', b.status, 'due_on', b.due_on)
      from public.bills b where b.customer_id = c.id order by b.period_start desc limit 1),
    'payments', coalesce((select jsonb_agg(x order by x ->> 'confirmed_at' desc) from (
        select jsonb_build_object('amount_kes', p.amount_kes, 'method', p.method, 'receipt_no', p.receipt_no,
          'confirmed_at', p.confirmed_at) x
        from public.payments p where p.customer_id = c.id and p.status = 'confirmed' and p.confirmed_at >= v_from
        order by p.confirmed_at desc limit 12) q), '[]'),
    'pump_events', coalesce((select jsonb_agg(jsonb_build_object('action', q.action, 'origin', q.origin,
        'reason', case q.origin when 'automatic' then q.reason
                                 when 'protective' then 'Protective stop: suspected pipeline leak.'
                                 else 'Requested by the water system team.' end,
        'requested_at', q.requested_at, 'confirmed_at', q.confirmed_at, 'simulated', q.controller = 'simulated')
        order by q.confirmed_at desc)
      from public.control_requests q where q.site_id = c.site_id and q.status = 'confirmed' and q.confirmed_at >= v_from), '[]'),
    'service_events', coalesce((select jsonb_agg(jsonb_build_object('reference', i.reference, 'title', i.title,
        'detected_at', i.detected_at, 'recovered_at', i.recovered_at, 'closed_at', i.closed_at, 'status', i.status)
        order by i.detected_at desc)
      from public.incidents i where i.site_id = c.site_id and (i.detected_at >= v_from or i.status <> 'closed')), '[]'),
    'messages', case when c.profile_id = (select auth.uid()) or public._can_manage_site(c.site_id) then
      coalesce((select jsonb_agg(jsonb_build_object('title', n.title, 'at', n.created_at, 'channels', n.channels) order by n.created_at desc)
        from public.notifications n where n.recipient_profile_id = c.profile_id and c.profile_id is not null
          and n.created_at >= v_from), '[]') end,
    'period', jsonb_build_object('days', v_days, 'from', v_from, 'to', now()));
end;
$$;

-- Customers that can be viewed as a farmer from the scope menu (providers; demonstration customers and customers
-- with their own account first). Names only, no numbers.
create function public.farmer_choices(p_site uuid default null) returns table (id uuid, name text, site_id uuid,
  site_name text, kind text, has_account boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, c.full_name, c.site_id, s.name, c.kind, c.profile_id is not null
  from public.customers c join public.sites s on s.id = c.site_id
  where c.status = 'active' and public._can_manage_site(c.site_id) and (p_site is null or c.site_id = p_site)
    and (c.profile_id is not null or c.kind = 'farm')
  order by (c.profile_id is not null) desc, c.full_name
  limit 12;
$$;

-- 6. Users shows customer accounts as "Customer", not "No site access" -------------------------------------------------
-- The function gains one output column, so it is recreated (same name, same grant).
drop function if exists public.admin_list_users(uuid);
create function public.admin_list_users(p_site uuid)
returns table (user_id uuid, full_name text, email text, phone_masked text, has_phone boolean, role public.member_role,
               account_status public.account_status, last_sign_in_at timestamptz, created_at timestamptz,
               is_platform_admin boolean, customer_site text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.full_name, case when p.account_status = 'deleted' then null else u.email::text end,
         public.mask_phone(p.phone_e164), p.phone_e164 is not null, m.role, p.account_status, u.last_sign_in_at,
         coalesce(m.created_at, u.created_at), p.is_platform_admin,
         (select s.name from public.customers c join public.sites s on s.id = c.site_id where c.profile_id = p.id limit 1)
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.site_members m on m.user_id = p.id and m.site_id = p_site
  where public._is_platform_admin()
    and (m.user_id is not null
         or not exists (select 1 from public.site_members o where o.user_id = p.id))
  order by p.full_name;
$$;

revoke all on function public._my_customer_ids(), public._my_customer_sites(), public._tank_guard(),
  public._control_confirmed_notify(), public._repair_recorded_notify() from public, anon;
grant execute on function public._my_customer_ids(), public._my_customer_sites() to authenticated;
revoke all on function public.admin_customer_link(uuid, uuid), public.farmer_home(uuid, int), public.farmer_choices(uuid),
  public.admin_list_users(uuid) from public, anon;
grant execute on function public.admin_customer_link(uuid, uuid), public.farmer_home(uuid, int), public.farmer_choices(uuid),
  public.admin_list_users(uuid) to authenticated;
