-- Farmer role access (owner's request, 18 Dec 2026: "add farmer user to database and ensure he is roled, so that he
-- appears like the rest"; the farmer dashboard to the owner's mockup). Expand only, no new table.
--
-- A Farmer is a member of one water system with the narrowest access: the system's status (site, assets, sensor
-- readings, incidents, alert rules, controller requests), never staff, messages, contacts, customers or the audit log.
-- is_site_member() therefore no longer counts farmers; they get their own read policies below. A farmer may request a
-- pump stop or start on their own system (recent code, reason), which counts only when the local controller confirms
-- (simulated on demonstration sites; nothing is actuated on real sites).

create or replace function public.is_site_member(p_site_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.site_members m join public.profiles p on p.id = m.user_id
                 where m.site_id = p_site_id and m.user_id = (select auth.uid()) and p.account_status = 'active'
                   and m.role <> 'farmer');
$$;

create function public._farmer_site_access(p_site uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.site_members m join public.profiles p on p.id = m.user_id
                 where m.site_id = p_site and m.user_id = (select auth.uid()) and p.account_status = 'active'
                   and m.role = 'farmer');
$$;

create policy "Members read their own membership" on public.site_members for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Farmers read their water system" on public.sites for select to authenticated
  using (public._farmer_site_access(id));
create policy "Farmers read their system's assets" on public.assets for select to authenticated
  using (public._farmer_site_access(site_id));
create policy "Farmers read their system's readings" on public.readings for select to authenticated
  using (public._farmer_site_access(site_id));
create policy "Farmers read their system's rules" on public.alert_rules for select to authenticated
  using (public._farmer_site_access(site_id));
create policy "Farmers read their system's incidents" on public.incidents for select to authenticated
  using (public._farmer_site_access(site_id));
create policy "Farmers read their system's pump requests" on public.control_requests for select to authenticated
  using (public._farmer_site_access(site_id));

-- Farmers never read staff profiles (staff still see the farmer's).
alter policy "Read own profile and co-members" on public.profiles
  using (id = (select auth.uid()) or (public._is_active_account() and exists (
    select 1 from public.site_members mine join public.site_members theirs using (site_id)
    where mine.user_id = (select auth.uid()) and mine.role <> 'farmer' and theirs.user_id = profiles.id)));

-- Pump requests from the app: operators, technicians, site administrators and farmers (their own system).
-- Copied from 20261217050100_incidents_v2.sql; change: 'farmer' allowed.
create or replace function public.control_request(p_site uuid, p_incident uuid, p_action text, p_reason text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if public.site_role(p_site) is null or public.site_role(p_site) not in ('operator', 'technician', 'admin', 'farmer') then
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

-- Notifications: people with the Farmer role hear what customers hear (tank full, pump restarted), with customer
-- wording, never staff wording. Copied from 20261217200000_farmer_access.sql; changes: farmers in the customer
-- audience (each person once) and never in the staff branch.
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
    where m.site_id = p_site and p.account_status = 'active' and m.role <> 'farmer'
      and (p_only_contact is null)
      and (case when p_only_profile is not null then p.id = p_only_profile
           else (p_actor is null or p.id <> p_actor)
                and (m.role::text = any (p_audiences))
                and (m.role <> 'technician' or v_tech is null or p.id = v_tech) end)
    union all
    -- Customers (farmers, households) with their own account on this water system (17 Dec 2026), and people with
    -- the Farmer role on it (18 Dec 2026); each person once.
    select p.id, null::uuid, p.locale, 'customer'
    from public.profiles p
    where p.account_status = 'active' and p_only_contact is null and p_only_profile is null
      and 'customer' = any (p_audiences) and (p_actor is null or p.id <> p_actor)
      and (exists (select 1 from public.customers c where c.profile_id = p.id and c.site_id = p_site and c.status = 'active')
           or exists (select 1 from public.site_members f where f.user_id = p.id and f.site_id = p_site and f.role = 'farmer'))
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

-- Linking a customer record to a sign-in account (Customers -> App access) also gives the account the Farmer role on
-- that water system, so the person appears in Users like everyone else. Staff accounts are still refused.
-- Copied from 20261217200000_farmer_access.sql; changes: farmers may be linked; the Farmer membership is added.
create or replace function public.admin_customer_link(p_customer uuid, p_profile uuid) returns text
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
    if exists (select 1 from public.site_members where user_id = p_profile and role <> 'farmer') then return 'account_is_staff'; end if;
    insert into public.site_members (site_id, user_id, role) values (v_c.site_id, p_profile, 'farmer')
      on conflict do nothing;
  end if;
  update public.customers set profile_id = p_profile where id = p_customer;
  perform public._audit((select auth.uid()), 'web', v_c.site_id, 'customer', p_customer,
    case when p_profile is null then 'customer_account_unlinked' else 'customer_account_linked' end,
    jsonb_build_object('before', v_c.profile_id, 'after', p_profile));
  return 'ok';
end;
$$;

-- The farmer dashboard (owner's mockup): one read for the farmer's own water system and, when linked, their customer
-- record. p_customer: a customer (their own, or one a provider manages: View as). p_profile: a farmer member a provider
-- previews. Neither: the caller's own. Never staff names, messages of others, contacts or other customers.
create function public.farmer_dashboard(p_customer uuid default null, p_profile uuid default null, p_days int default 30)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.customers;
  v_me uuid := (select auth.uid());
  v_profile uuid;
  v_site uuid;
  v_meter uuid;
  v_days int := least(greatest(coalesce(p_days, 30), 1), 92);
  v_from timestamptz;
  v_today timestamptz;
  v_tz text;
  v_own boolean;
begin
  if not public._is_active_account() then return null; end if;
  if p_customer is not null then
    select * into c from public.customers where id = p_customer;
    if c.id is null or (c.profile_id is distinct from v_me and not public._can_manage_site(c.site_id)) then return null; end if;
    v_site := c.site_id;
    v_profile := c.profile_id;
  elsif p_profile is not null and p_profile <> v_me then
    select m.site_id into v_site from public.site_members m
      where m.user_id = p_profile and m.role = 'farmer' and public._can_manage_site(m.site_id) order by m.created_at limit 1;
    if v_site is null then return null; end if;
    v_profile := p_profile;
  else
    v_profile := v_me;
    select * into c from public.customers where profile_id = v_me and status = 'active' order by created_at limit 1;
    v_site := c.site_id;
    if v_site is null then
      select m.site_id into v_site from public.site_members m join public.profiles p on p.id = m.user_id
        where m.user_id = v_me and m.role = 'farmer' and p.account_status = 'active' order by m.created_at limit 1;
    end if;
  end if;
  if v_site is null then return jsonb_build_object('customer', null, 'site', null); end if;
  if c.id is null and v_profile is not null then
    select * into c from public.customers where profile_id = v_profile and site_id = v_site and status = 'active' limit 1;
  end if;
  v_own := v_profile is not null and v_profile = v_me;

  select timezone into v_tz from public.sites where id = v_site;
  v_today := date_trunc('day', now() at time zone v_tz) at time zone v_tz;
  v_from := v_today - make_interval(days => v_days - 1);
  if c.id is not null then
    select id into v_meter from public.meters where customer_id = c.id and status <> 'removed' order by installed_on desc limit 1;
  end if;

  return jsonb_build_object(
    'farmer', jsonb_build_object('name', coalesce(c.full_name, (select full_name from public.profiles where id = v_profile)),
      'is_farmer_member', exists (select 1 from public.site_members where user_id = v_profile and site_id = v_site and role = 'farmer')),
    'customer', case when c.id is null then null else jsonb_build_object('id', c.id, 'name', c.full_name,
      'account_no', c.account_no, 'kind', c.kind, 'zone', c.zone, 'has_account', c.profile_id is not null,
      'is_simulated', c.is_simulated) end,
    'site', (select jsonb_build_object('id', s.site_id, 'name', s.name, 'location', s.location, 'timezone', s.timezone,
        'status', s.status, 'last_reading_at', s.last_reading_at, 'is_simulated', s.is_simulated,
        'auto_pump_control', (select auto_pump_control from public.sites where id = s.site_id),
        'latitude', (select latitude from public.sites where id = s.site_id),
        'longitude', (select longitude from public.sites where id = s.site_id))
      from public.site_status s where s.site_id = v_site),
    'latest', coalesce((select jsonb_object_agg(l.metric, jsonb_build_object('value', l.value, 'at', l.measured_at))
      from public.latest_readings l where l.site_id = v_site
        and l.metric in ('tank_level', 'pump_running', 'flow_rate', 'outlet_flow', 'solar_power', 'pressure')), '{}'),
    -- Water pumped today (m³) = flow (m³/h) x hours to the next reading, at most 15 minutes (as dashboard_summary).
    'today', jsonb_build_object('pumped_m3', (select round(coalesce(sum(f.value * least(extract(epoch from
          (coalesce(f.next_at, f.measured_at) - f.measured_at)) / 3600.0, 0.25)), 0)::numeric, 2)
        from (select r.value, r.measured_at, lead(r.measured_at) over (partition by r.device_id order by r.measured_at) as next_at
              from public.readings r where r.site_id = v_site and r.metric = 'flow_rate' and r.measured_at >= v_today) f)),
    'trend', coalesce((select jsonb_agg(jsonb_build_object('at', r.measured_at, 'value', r.value) order by r.measured_at)
      from public.readings r where r.site_id = v_site and r.metric = 'tank_level' and r.measured_at > now() - interval '24 hours'), '[]'),
    'leak', (select jsonb_build_object('reference', i.reference, 'title', i.title, 'detected_at', i.detected_at)
      from public.incidents i join public.alert_rules r on r.id = i.rule_id
      where i.site_id = v_site and r.condition = 'flow_imbalance' and i.status in ('open', 'acknowledged', 'assigned')
      order by i.detected_at desc limit 1),
    'maintenance', (select jsonb_build_object('title', t.title, 'due_on', t.due_on)
      from public.maintenance_tasks t where t.site_id = v_site and t.status in ('planned', 'scheduled') and t.due_on is not null
      order by t.due_on limit 1),
    'waiting', exists (select 1 from public.control_requests q where q.site_id = v_site and q.status = 'awaiting_controller'),
    'can_control', v_own and exists (select 1 from public.site_members m where m.user_id = v_me and m.site_id = v_site
      and m.role in ('farmer', 'operator', 'technician', 'admin')),
    'meter', (select jsonb_build_object('serial', ms.serial, 'latest_m3', ms.latest_m3, 'latest_at', ms.latest_at,
        'today_m3', ms.today_m3, 'avg_daily_m3', ms.avg_daily_m3, 'usage_status', ms.usage_status)
      from public.meter_status ms where ms.meter_id = v_meter),
    'usage', coalesce((select jsonb_agg(jsonb_build_object('day', d::date,
        'm3', round(greatest(coalesce(public._meter_at(v_meter, (d + interval '1 day') at time zone v_tz)
                               - public._meter_at(v_meter, d at time zone v_tz), 0), 0), 3)) order by d)
      from generate_series((v_from at time zone v_tz), (now() at time zone v_tz), interval '1 day') d
      where v_meter is not null), '[]'),
    'bill', case when c.id is null then null else (select jsonb_build_object('number', b.number, 'period_start', b.period_start,
        'usage_m3', b.usage_m3, 'amount_kes', b.amount_kes, 'paid_kes', b.paid_kes, 'status', b.status, 'due_on', b.due_on)
      from public.bills b where b.customer_id = c.id order by b.period_start desc limit 1) end,
    'payments', case when c.id is null then '[]'::jsonb else coalesce((select jsonb_agg(x order by x ->> 'confirmed_at' desc) from (
        select jsonb_build_object('amount_kes', p.amount_kes, 'method', p.method, 'receipt_no', p.receipt_no,
          'confirmed_at', p.confirmed_at) x
        from public.payments p where p.customer_id = c.id and p.status = 'confirmed' and p.confirmed_at >= v_from
        order by p.confirmed_at desc limit 12) q), '[]') end,
    'pump_events', coalesce((select jsonb_agg(jsonb_build_object('action', q.action, 'origin', q.origin,
        'reason', case q.origin when 'automatic' then q.reason
                                 when 'protective' then 'Protective stop: suspected pipeline leak.'
                                 else case when q.requested_by = v_profile then 'Requested by you.' else 'Requested by the water system team.' end end,
        'requested_at', q.requested_at, 'confirmed_at', q.confirmed_at, 'simulated', q.controller = 'simulated')
        order by q.confirmed_at desc)
      from public.control_requests q where q.site_id = v_site and q.status = 'confirmed' and q.confirmed_at >= v_from), '[]'),
    'service_events', coalesce((select jsonb_agg(jsonb_build_object('reference', i.reference, 'title', i.title,
        'detected_at', i.detected_at, 'recovered_at', i.recovered_at, 'closed_at', i.closed_at, 'status', i.status)
        order by i.detected_at desc)
      from public.incidents i where i.site_id = v_site and (i.detected_at >= v_from or i.status <> 'closed')), '[]'),
    'messages', case when v_own or public._can_manage_site(v_site) then
      coalesce((select jsonb_agg(jsonb_build_object('title', n.title, 'at', n.created_at, 'channels', n.channels) order by n.created_at desc)
        from public.notifications n where n.recipient_profile_id = v_profile and v_profile is not null
          and n.created_at >= v_from), '[]') end,
    'period', jsonb_build_object('days', v_days, 'from', v_from, 'to', now()));
end;
$$;

-- Farmers to preview from the scope menu (providers): Farmer members and farm customers. Names only, no numbers.
create function public.farmer_people(p_site uuid default null) returns table (customer_id uuid, profile_id uuid, name text,
  site_id uuid, site_name text, has_account boolean)
language sql stable security definer set search_path = '' as $$
  select * from (
    select c.id, null::uuid, c.full_name, c.site_id, s.name, c.profile_id is not null
    from public.customers c join public.sites s on s.id = c.site_id
    where c.status = 'active' and public._can_manage_site(c.site_id) and (p_site is null or c.site_id = p_site)
      and (c.profile_id is not null or c.kind = 'farm')
    union all
    select null::uuid, p.id, p.full_name, m.site_id, s.name, true
    from public.site_members m join public.profiles p on p.id = m.user_id join public.sites s on s.id = m.site_id
    where m.role = 'farmer' and p.account_status = 'active' and public._can_manage_site(m.site_id)
      and (p_site is null or m.site_id = p_site)
      and not exists (select 1 from public.customers c where c.profile_id = p.id and c.site_id = m.site_id)
  ) x (customer_id, profile_id, name, site_id, site_name, has_account)
  order by has_account desc, name
  limit 12;
$$;

revoke all on function public._farmer_site_access(uuid), public.farmer_dashboard(uuid, uuid, int),
  public.farmer_people(uuid) from public, anon;
grant execute on function public._farmer_site_access(uuid), public.farmer_dashboard(uuid, uuid, int),
  public.farmer_people(uuid) to authenticated;
