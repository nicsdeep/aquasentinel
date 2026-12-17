-- A fault that comes back after flow was restored is alerted again (owner's report, 17 Dec 2026). Expand-only:
-- two internal functions redefined with the same signatures; no data is changed.
--
-- Found live: incident AS-0019 was "recovered" (flow restored, not yet closed). Three later pump faults opened nothing
-- and notified nobody, because the rule engine only opens an incident when the rule has none that is not closed, and
-- every message for an incident is deduplicated per event. Now:
--   * a recurrence on a recovered incident reopens that same incident (still one incident per rule) and sends the
--     "incident detected" alert again to administrators, owner/operator, committee and the assigned technician;
--   * each recovery is announced again ("flow restored"), once per recovery.
-- Each recurrence and recovery has its own dedupe key (its sequence number from the audit log: 1st, 2nd, …), so nothing
-- is ever sent twice for the same event.

create or replace function public._evaluate_rules(p_site uuid) returns void
language plpgsql security definer set search_path = '' as $$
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
      insert into public.incidents (reference, site_id, rule_id, title, severity, evidence, detected_at, is_simulated)
      select 'AS-' || lpad(nextval('public.incident_reference_seq')::text, 4, '0'), p_site, r.id, r.name, r.severity,
        jsonb_build_object('kind', r.condition, 'metric', coalesce(r.metric::text, 'flow_rate'),
          'value', round(v_val_max::numeric, 1), 'unit', v_unit, 'threshold', r.threshold,
          'minutes', r.sustain_minutes, 'window_start', v_from, 'window_end', v_as_of,
          'suspected_cause', r.suspected_cause, 'recommended_action', r.recommended_action,
          'rule_explanation', r.explanation),
        v_as_of, s.is_simulated
      from public.sites s where s.id = p_site
      returning id into v_new_id;
      perform public._audit(null, 'system', p_site, 'incident', v_new_id, 'detected',
        jsonb_build_object('rule', r.name, 'suspected_cause', r.suspected_cause));
      perform public._notify_incident(v_new_id);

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
$$;

create or replace function public._mark_recovered(p_incident uuid, p_method public.recovery_method, p_actor uuid,
  p_channel public.action_channel, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_inc public.incidents;
begin
  update public.incidents set status = 'recovered', recovered_at = now(), recovery_method = p_method
    where id = p_incident and status in ('open', 'acknowledged', 'assigned')
    returning * into v_inc;
  if v_inc.id is null then return; end if;
  perform public._audit(p_actor, p_channel, v_inc.site_id, 'incident', v_inc.id, 'recovery_verified',
    jsonb_build_object('method', p_method, 'note', p_note));
  perform public._notify('incident_recovered', v_inc.site_id, 'incident', v_inc.id, v_inc.id,
    public._incident_data(v_inc.id) || jsonb_build_object('technician_id', v_inc.assigned_to,
      'dedupe', 'recovered:' || (select count(*) from public.audit_log
                                  where entity_id = v_inc.id and action = 'recovery_verified')::text),
    case when v_inc.assigned_to is null then array['admin', 'operator', 'committee']
         else array['admin', 'operator', 'committee', 'technician'] end,
    p_actor);
  perform public._notify_service_restored(v_inc.id);
end;
$$;
