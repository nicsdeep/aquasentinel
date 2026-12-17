-- Administrator dashboards (owner's mockups, 17 Dec 2026; Unified administration PR 2). Expand-only.
--
-- 1. Water-system locations: optional coordinates on `sites`, entered by the Super administrator (recent code, audited).
--    Nothing is guessed: a system without coordinates is listed, never placed on the map.
-- 2. One read function, `dashboard_summary`, for every administrator perspective. It aggregates existing tables only
--    (no new table, no stored copies). The database decides the scope and what each perspective may see:
--    county oversight gets no names, messages or activity log, exactly as its RLS policies.

alter table public.sites
  add column latitude double precision check (latitude between -90 and 90),
  add column longitude double precision check (longitude between -180 and 180),
  add column location_source text check (char_length(location_source) <= 200),
  add constraint sites_coordinates_paired check ((latitude is null) = (longitude is null));

comment on column public.sites.location_source is
  'Where the coordinates come from (e.g. "GPS reading at the intake, 2027-01-10"). Shown with the map; never invented.';

create function public.admin_site_location_set(p_site uuid, p_latitude double precision, p_longitude double precision,
  p_source text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_source text := nullif(btrim(coalesce(p_source, '')), '');
begin
  if not public._is_platform_admin() then return 'not_authorised'; end if;
  if not public._recent_otp_sign_in() then return 'reauth_required'; end if;
  if not exists (select 1 from public.sites where id = p_site) then return 'not_found'; end if;
  if (p_latitude is null) <> (p_longitude is null)
     or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then return 'invalid_location'; end if;
  if p_latitude is not null and (v_source is null or char_length(v_source) > 200) then return 'source_required'; end if;
  update public.sites set latitude = p_latitude, longitude = p_longitude,
    location_source = case when p_latitude is null then null else v_source end
  where id = p_site;
  perform public._audit((select auth.uid()), 'web', p_site, 'site', p_site, 'site_location_set',
    jsonb_build_object('latitude', p_latitude, 'longitude', p_longitude, 'source', v_source));
  return 'ok';
end;
$$;

-- The dashboard for one scope: the platform (p_org and p_site null; Super administrator), an organisation (its
-- administrators or the Super administrator), or one water system (anyone who may read it).
-- p_days: 1 (hourly buckets), 7 or 30 (daily buckets in the water system's time zone).
create function public.dashboard_summary(p_org uuid default null, p_site uuid default null, p_days int default 7)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_platform boolean := public._is_platform_admin();
  v_kind text;
  v_sites uuid[];
  v_days int := case when p_days in (1, 7, 30) then p_days else 7 end;
  v_from timestamptz;
  v_personal boolean;
  v_result jsonb;
begin
  if not public._is_active_account() then return jsonb_build_object('error', 'not_authorised'); end if;
  v_from := case when v_days = 1 then date_trunc('hour', now()) - interval '23 hours'
                 else date_trunc('day', now() at time zone 'Africa/Nairobi') at time zone 'Africa/Nairobi'
                      - make_interval(days => v_days - 1) end;

  if p_site is not null then
    v_kind := case when v_platform then 'platform'
                   else coalesce(public._org_site_access(p_site), public.site_role(p_site)::text) end;
    if v_kind is null then return jsonb_build_object('error', 'not_authorised'); end if;
    v_sites := array[p_site];
  elsif p_org is not null then
    if not (v_platform or public._is_org_admin(p_org)) then return jsonb_build_object('error', 'not_authorised'); end if;
    select kind::text into v_kind from public.organisations where id = p_org;
    if v_kind is null then return jsonb_build_object('error', 'not_found'); end if;
    select coalesce(array_agg(site_id), '{}') into v_sites
    from public.organisation_sites where organisation_id = p_org and ended_at is null;
  else
    if not v_platform then return jsonb_build_object('error', 'not_authorised'); end if;
    v_kind := 'platform';
    select coalesce(array_agg(id), '{}') into v_sites from public.sites;
  end if;
  -- County oversight (and a county viewed with View as) never sees names, messages or the activity log.
  v_personal := v_kind <> 'county';

  with
  systems as (
    select s.site_id, s.name, s.location, s.status, s.active_incidents, s.last_reading_at, s.is_simulated,
           si.latitude, si.longitude, si.location_source
    from public.site_status s join public.sites si on si.id = s.site_id
    where s.site_id = any(v_sites)
  ),
  active as (
    select i.*, p.full_name as assignee
    from public.incidents i left join public.profiles p on p.id = i.assigned_to
    where i.site_id = any(v_sites) and i.status <> 'closed'
  ),
  flow as (
    select r.site_id, r.measured_at, r.value,
           lead(r.measured_at) over (partition by r.device_id order by r.measured_at) as next_at, si.timezone
    from public.readings r join public.sites si on si.id = r.site_id
    where r.site_id = any(v_sites) and r.metric = 'flow_rate' and r.measured_at >= v_from
  ),
  -- Volume (m³) = flow (m³/h) x hours until the next reading, capped at 15 minutes so a data gap never counts as flow.
  supply as (
    select case when v_days = 1 then date_trunc('hour', measured_at)
                else date_trunc('day', measured_at at time zone timezone) at time zone timezone end as bucket,
           sum(value * least(extract(epoch from (coalesce(next_at, measured_at) - measured_at)) / 3600.0, 0.25)) as m3,
           count(*) as readings
    from flow group by 1
  ),
  buckets as (
    select g as bucket from generate_series(v_from,
      case when v_days = 1 then date_trunc('hour', now()) else v_from + make_interval(days => v_days - 1) end,
      case when v_days = 1 then interval '1 hour' else interval '1 day' end) g
  ),
  latest as (
    select distinct on (r.site_id, r.metric) r.site_id, r.metric::text as metric, r.value, r.unit, r.measured_at, r.source
    from public.readings r
    where r.site_id = any(v_sites) and r.measured_at > now() - interval '7 days'
    order by r.site_id, r.metric, r.measured_at desc
  ),
  -- Storage trend over the last 24 hours (least squares, % per hour) per water system: a full solar day, so the
  -- daytime filling and night-time use are both in it.
  tank as (
    select r.site_id,
           regr_slope(r.value, extract(epoch from r.measured_at) / 3600.0) as pct_per_hour,
           count(*) as n
    from public.readings r
    where r.site_id = any(v_sites) and r.metric = 'tank_level' and r.measured_at > now() - interval '24 hours'
    group by r.site_id
  ),
  -- Each time a fault happened in the period: a new incident, or a fault that came back on the same incident
  -- (audited `recurred`, migration fault_recurrence_alerts).
  occurrences as (
    select i.site_id, i.rule_id, i.title, i.reference, i.detected_at as at
    from public.incidents i
    where i.site_id = any(v_sites) and i.detected_at >= v_from
    union all
    select i.site_id, i.rule_id, i.title, i.reference, a.occurred_at
    from public.audit_log a join public.incidents i on i.id = a.entity_id
    where a.entity = 'incident' and a.action = 'recurred' and a.occurred_at >= v_from and i.site_id = any(v_sites)
  ),
  repeated as (
    select o.site_id, o.rule_id, min(o.title) as title, count(*) as times, max(o.at) as last_at,
           (array_agg(o.reference order by o.at desc))[1] as reference
    from occurrences o
    group by o.site_id, o.rule_id having count(*) >= 2
  )
  select jsonb_build_object(
    'scope', jsonb_build_object('kind', v_kind, 'days', v_days, 'from', v_from, 'personal', v_personal,
                                'generated_at', now()),
    'systems', coalesce((select jsonb_agg(to_jsonb(s) order by
        array_position(array['needs_attention', 'warning', 'offline', 'normal'], s.status), s.name) from systems s), '[]'),
    'health', jsonb_build_object(
      'total', (select count(*) from systems),
      'normal', (select count(*) from systems where status = 'normal'),
      'issues', (select count(*) from systems where status in ('warning', 'needs_attention')),
      'offline', (select count(*) from systems where status = 'offline')),
    'incidents', jsonb_build_object(
      'active', (select count(*) from active),
      'needs_attention', (select count(*) from active where severity = 'needs_attention'),
      'warning', (select count(*) from active where severity = 'warning'),
      'list', coalesce((select jsonb_agg(jsonb_build_object(
          'id', a.id, 'reference', a.reference, 'title', a.title, 'status', a.status, 'severity', a.severity,
          'site_id', a.site_id, 'site_name', (select name from public.sites where id = a.site_id),
          'detected_at', a.detected_at, 'assigned_at', a.assigned_at,
          'condition', (select r.condition from public.alert_rules r where r.id = a.rule_id),
          'metric', (select r.metric from public.alert_rules r where r.id = a.rule_id),
          'assignee', case when v_personal then a.assignee end)
        order by (a.severity = 'needs_attention') desc, a.detected_at desc)
        from (select * from active order by (severity = 'needs_attention') desc, detected_at desc limit 5) a), '[]')),
    'maintenance', jsonb_build_object(
      'in_progress', (select count(*) from active where status = 'assigned'),
      'awaiting', (select count(*) from active where status in ('open', 'acknowledged')),
      'verifying', (select count(*) from active where status = 'recovered'),
      'completed', (select count(*) from public.incidents
                    where site_id = any(v_sites) and status = 'closed' and closed_at >= v_from)),
    'supply', jsonb_build_object(
      'bucket', case when v_days = 1 then 'hour' else 'day' end,
      'series', coalesce((select jsonb_agg(jsonb_build_object('at', b.bucket, 'm3', round(s.m3::numeric, 2),
                                                               'readings', coalesce(s.readings, 0)) order by b.bucket)
                          from buckets b left join supply s on s.bucket = b.bucket), '[]'),
      'total_m3', (select round(coalesce(sum(m3), 0)::numeric, 2) from supply)),
    'latest', coalesce((select jsonb_agg(to_jsonb(l)) from latest l), '[]'),
    'storage', coalesce((select jsonb_agg(jsonb_build_object('site_id', t.site_id,
        'pct_per_hour', round(t.pct_per_hour::numeric, 3), 'readings', t.n)) from tank t), '[]'),
    'communications', case when v_personal then jsonb_build_object(
      'delivered', (select count(*) from public.sms_messages where site_id = any(v_sites) and direction = 'outbound'
                    and status = 'delivered' and created_at >= v_from),
      'sent', (select count(*) from public.sms_messages where site_id = any(v_sites) and direction = 'outbound'
               and status in ('sent', 'queued') and created_at >= v_from),
      'failed', (select count(*) from public.sms_messages where site_id = any(v_sites) and direction = 'outbound'
                 and status in ('failed', 'rejected') and created_at >= v_from),
      'replies', (select count(*) from public.sms_messages where site_id = any(v_sites) and direction = 'inbound'
                  and created_at >= v_from),
      'awaiting_ack', (select count(*) from public.notifications where site_id = any(v_sites)
                       and incident_id is not null and recipient_profile_id is not null and acknowledged_at is null
                       and created_at >= v_from)) end,
    'activity', case when v_personal then coalesce((select jsonb_agg(x order by x.occurred_at desc) from (
        select a.id, a.occurred_at, a.action, a.entity, a.entity_id, a.site_id, a.details, p.full_name as actor
        from public.audit_log a left join public.profiles p on p.id = a.actor_id
        where a.site_id = any(v_sites)
        order by a.occurred_at desc limit 8) x), '[]')
      else coalesce((select jsonb_agg(x order by x.occurred_at desc) from (
        select i.id, coalesce(i.closed_at, i.detected_at) as occurred_at,
               case when i.closed_at is not null then 'incident_closed' else 'incident_detected' end as action,
               'incident' as entity, i.id as entity_id, i.site_id, jsonb_build_object('reference', i.reference,
               'title', i.title) as details, null::text as actor
        from public.incidents i where i.site_id = any(v_sites)
        order by coalesce(i.closed_at, i.detected_at) desc limit 8) x), '[]') end,
    'repeated', coalesce((select jsonb_agg(to_jsonb(r)) from repeated r), '[]'),
    'platform', case when v_kind = 'platform' and p_site is null then jsonb_build_object(
      -- Administration events that belong to no water system (organisations, accounts, View as).
      'audit', coalesce((select jsonb_agg(x order by x.occurred_at desc) from (
        select a.id, a.occurred_at, a.action, a.entity, a.entity_id, a.details, p.full_name as actor
        from public.audit_log a left join public.profiles p on p.id = a.actor_id
        where a.site_id is null order by a.occurred_at desc limit 6) x), '[]'),
      'users', (select count(*) from public.profiles where account_status = 'active'),
      'organisations', coalesce((select jsonb_agg(jsonb_build_object('kind', k.kind, 'total', k.total, 'with_systems', k.linked))
        from (select o.kind, count(*) as total,
                     count(*) filter (where exists (select 1 from public.organisation_sites l
                                                    where l.organisation_id = o.id and l.ended_at is null)) as linked
              from public.organisations o group by o.kind) k), '[]')) end
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function public.admin_site_location_set(uuid, double precision, double precision, text),
  public.dashboard_summary(uuid, uuid, int) from public, anon;
grant execute on function public.admin_site_location_set(uuid, double precision, double precision, text),
  public.dashboard_summary(uuid, uuid, int) to authenticated;
