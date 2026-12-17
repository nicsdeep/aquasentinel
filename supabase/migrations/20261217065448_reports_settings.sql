-- Reports & analytics, Settings and Security & audit (owner's brief 18 Dec 2026). Expand-only, no new table: read
-- functions over existing tables and views, and one audited setting change.

-- Metered consumption per day and by zone and customer type over a period (providers only; county gets null).
-- Use in a day = the last reading of the day minus the last reading before it, per meter (cumulative meters).
create function public.consumption_report(p_sites uuid[], p_days integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  with s as (select id, timezone from public.sites where id = any (p_sites) and public._can_manage_site(id)),
  days as (
    select generate_series(((now() at time zone 'Africa/Nairobi')::date - (least(greatest(p_days, 1), 90) - 1)),
                           (now() at time zone 'Africa/Nairobi')::date, interval '1 day')::date as d
  ),
  per as (
    select m.id as meter_id, c.zone, c.kind, days.d,
      greatest(coalesce((select r.reading_m3 from public.meter_readings r where r.meter_id = m.id
                          and r.read_at < ((days.d + 1)::timestamp at time zone 'Africa/Nairobi') order by r.read_at desc limit 1), 0)
             - coalesce((select r.reading_m3 from public.meter_readings r where r.meter_id = m.id
                          and r.read_at < (days.d::timestamp at time zone 'Africa/Nairobi') order by r.read_at desc limit 1),
                        (select min(r.reading_m3) from public.meter_readings r where r.meter_id = m.id)), 0) as m3
    from public.meters m join s on s.id = m.site_id left join public.customers c on c.id = m.customer_id
    cross join days
    where m.status <> 'removed'
  )
  select case when not exists (select 1 from s) then null else jsonb_build_object(
    'days', least(greatest(p_days, 1), 90),
    'total_m3', coalesce((select round(sum(m3), 1) from per), 0),
    'series', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'm3', m3) order by d) from (select d, round(sum(m3), 2) as m3 from per group by d) x), '[]'),
    'by_zone', coalesce((select jsonb_agg(jsonb_build_object('zone', zone, 'm3', m3, 'meters', meters) order by m3 desc)
                          from (select coalesce(zone, 'Not assigned') as zone, round(sum(m3), 1) as m3, count(distinct meter_id) as meters from per group by 1) z), '[]'),
    'by_kind', coalesce((select jsonb_agg(jsonb_build_object('kind', kind, 'm3', m3) order by m3 desc)
                          from (select coalesce(kind, 'unassigned') as kind, round(sum(m3), 1) as m3 from per group by 1) k), '[]')
  ) end;
$$;

-- Incident response figures for reports (any role that can see the water systems; no names).
create function public.incident_report(p_sites uuid[], p_days integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  with s as (select id from public.sites where id = any (p_sites) and public.site_access(id) is not null),
  i as (select i.*, r.name as rule from public.incidents i join s on s.id = i.site_id left join public.alert_rules r on r.id = i.rule_id
        where i.detected_at >= now() - make_interval(days => least(greatest(p_days, 1), 90)))
  select jsonb_build_object(
    'total', (select count(*) from i),
    'closed', (select count(*) from i where status = 'closed'),
    'open', (select count(*) from i where status <> 'closed'),
    'needs_attention', (select count(*) from i where severity = 'needs_attention'),
    'mean_hours_to_acknowledge', (select round((avg(extract(epoch from acknowledged_at - detected_at)) / 3600)::numeric, 1) from i where acknowledged_at is not null),
    'mean_hours_to_restore', (select round((avg(extract(epoch from recovered_at - detected_at)) / 3600)::numeric, 1) from i where recovered_at is not null),
    'by_rule', coalesce((select jsonb_agg(jsonb_build_object('rule', rule, 'count', n) order by n desc) from (select coalesce(rule, 'Reported problem') as rule, count(*) as n from i group by 1) x), '[]')
  );
$$;

-- Alert thresholds (Settings): water-service managers only, recent code, audited with the old and new values.
create function public.alert_rule_set(p_rule uuid, p_threshold double precision, p_sustain integer, p_enabled boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare
  r public.alert_rules;
begin
  select * into r from public.alert_rules where id = p_rule;
  if r.id is null or not public._can_manage_site(r.site_id) then return 'not_authorised'; end if;
  if public.site_access(r.site_id) = 'operator' then return 'not_authorised'; end if;
  if not public._recent_otp_sign_in() then return 'reauth_required'; end if;
  if p_sustain is null or p_sustain not between 1 and 1440 then return 'invalid_duration'; end if;
  if r.threshold is not null and (p_threshold is null or p_threshold < 0 or (r.metric = 'tank_level' and p_threshold > 100)) then return 'invalid_threshold'; end if;
  update public.alert_rules set threshold = case when r.threshold is null then null else p_threshold end,
    sustain_minutes = p_sustain, enabled = coalesce(p_enabled, enabled)
  where id = r.id;
  perform public._audit((select auth.uid()), 'web', r.site_id, 'alert_rule', r.id, 'alert_rule_updated',
    jsonb_build_object('rule', r.name, 'from', jsonb_build_object('threshold', r.threshold, 'sustain_minutes', r.sustain_minutes, 'enabled', r.enabled),
      'to', jsonb_build_object('threshold', case when r.threshold is null then null else p_threshold end, 'sustain_minutes', p_sustain, 'enabled', coalesce(p_enabled, r.enabled))));
  return 'ok';
end;
$$;

-- Security & audit overview (Super administrator only): recent activity by channel, sensitive changes, account states,
-- identity drift and failed messages. Reads existing tables and the drift check; no personal details.
create function public.security_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public._is_platform_admin() then return null; end if;
  return jsonb_build_object(
    'events_24h', (select count(*) from public.audit_log where occurred_at > now() - interval '24 hours'),
    'by_channel', coalesce((select jsonb_object_agg(channel, n) from (select channel, count(*) as n from public.audit_log
                    where occurred_at > now() - interval '7 days' group by channel) x), '{}'),
    'sensitive_7d', (select count(*) from public.audit_log where occurred_at > now() - interval '7 days' and action in
      ('member_added', 'member_role_changed', 'account_status_changed', 'user_deleted', 'view_as_started', 'tariff_set',
       'alert_rule_updated', 'template_updated', 'site_location_set', 'asset_updated', 'control_requested')),
    'accounts', coalesce((select jsonb_object_agg(account_status, n) from (select account_status, count(*) as n from public.profiles group by 1) a), '{}'),
    'drift', (select count(*) from public.admin_identity_drift()),
    'sms_failed_7d', (select count(*) from public.sms_messages where status = 'failed' and created_at > now() - interval '7 days'),
    'admins', (select count(*) from public.profiles where is_platform_admin and account_status = 'active')
  );
end;
$$;

revoke all on function public.consumption_report(uuid[], integer), public.incident_report(uuid[], integer),
  public.alert_rule_set(uuid, double precision, integer, boolean), public.security_overview() from public, anon;
grant execute on function public.consumption_report(uuid[], integer), public.incident_report(uuid[], integer),
  public.alert_rule_set(uuid, double precision, integer, boolean), public.security_overview() to authenticated;

-- Threshold changes reach open Settings screens at once.
alter publication supabase_realtime add table public.alert_rules;
