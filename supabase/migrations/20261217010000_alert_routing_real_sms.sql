-- Alert routing by role and real SMS for real people (owner decision, 17 Dec 2026). Expand-only: redefined internal
-- functions with the same signatures, one new event type and template rows. No data is removed; template rows the
-- platform administrator has already edited are left exactly as they are.
--
-- Owner's choices (chat, 17 Dec 2026):
--   * Who hears about an incident:
--       admin       every change: detected, acknowledged, assigned, flow restored, closed (in the app, by SMS and push)
--       operator    every change
--       technician  only when assigned, then flow restored and closed for the incident they hold
--       committee   opened (detected) and flow restored only
--   * Demonstration sites: real people (profiles not marked is_demo) with a real number now receive real SMS.
--     Demo accounts and community contacts on a demonstration site stay recorded as "sent" and are never texted,
--     so no real community member is ever told that water is interrupted because of a simulation.
-- Everything else is unchanged: one notification per recipient per event (dedupe_key), "delivered" only on Africa's
-- Talking's delivery report, at most 3 attempts within 24 hours, nobody is notified of their own action, and live
-- sending still needs SMS_LIVE_APPROVED=true in the app.

-- 1. SMS rows: queued for real people, recorded only for demo accounts and contacts of demonstration sites ---------
create or replace function public._queue_sms(p_site uuid, p_incident uuid, p_notification uuid, p_profile uuid,
  p_contact uuid, p_body text, p_awaiting text default null, p_channel text default 'sms') returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_phone text;
  v_site_simulated boolean;
  v_recorded_only boolean;
begin
  select is_simulated into v_site_simulated from public.sites where id = p_site;
  if p_channel = 'app' then
    -- An answer shown in the app: recorded for the conversation (and any YES confirmation), never texted.
    insert into public.sms_messages (site_id, incident_id, notification_id, profile_id, direction, channel, phone_masked,
      body, status, awaiting_confirmation, is_simulated)
    values (p_site, p_incident, p_notification, p_profile, 'outbound', 'app', '', left(p_body, 480), 'sent', p_awaiting,
      coalesce(v_site_simulated, false));
    return;
  end if;
  if p_contact is not null then
    select phone_e164 into v_phone from public.community_contacts where id = p_contact and opted_out_at is null;
  else
    select phone_e164 into v_phone from public.profiles where id = p_profile;
  end if;
  -- On a demonstration site only real people are texted: never a demo account, never a community contact.
  v_recorded_only := coalesce(v_site_simulated, false) and (
    p_contact is not null
    or coalesce((select is_demo from public.profiles where id = p_profile), true));
  insert into public.sms_messages (site_id, incident_id, notification_id, profile_id, contact_id, direction, channel,
    phone_masked, body, status, awaiting_confirmation, is_simulated, error)
  values (p_site, p_incident, p_notification, p_profile, p_contact, 'outbound', 'sms', public.mask_phone(v_phone),
    left(p_body, 480),
    case when v_phone is null then 'failed'::public.sms_status
         when v_recorded_only then 'sent'::public.sms_status
         else 'queued'::public.sms_status end,
    p_awaiting, v_recorded_only,
    case when v_phone is null then 'No phone number' end);
end;
$$;

-- 2. Detected: administrators, owner/operator and committee, whatever the severity (technicians hear when assigned) --
create or replace function public._notify_incident(p_incident uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_inc public.incidents;
  v_condition text;
begin
  select * into v_inc from public.incidents where id = p_incident;
  if v_inc.id is null then return; end if;
  select condition::text into v_condition from public.alert_rules where id = v_inc.rule_id;
  perform public._notify('incident_detected', v_inc.site_id, 'incident', v_inc.id, v_inc.id,
    public._incident_data(v_inc.id), array['admin', 'operator', 'committee'], null, v_inc.severity::text);
  -- Community contacts hear only about urgent problems that may stop the water, never technical detail.
  if v_inc.severity = 'needs_attention' and v_condition is distinct from 'no_data' then
    perform public._notify('service_disruption', v_inc.site_id, 'incident', v_inc.id, v_inc.id,
      public._incident_data(v_inc.id), array['community'], null, 'needs_attention');
  end if;
end;
$$;

-- 3. Acknowledged: a new follow-up for administrators and the owner/operator ------------------------------------------
create or replace function public._acknowledge(p_incident uuid, p_actor uuid, p_channel public.action_channel)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_inc public.incidents;
  v_role public.member_role;
begin
  select * into v_inc from public.incidents where id = p_incident for update;
  if v_inc.id is null then return 'not_found'; end if;
  select role into v_role from public.site_members where site_id = v_inc.site_id and user_id = p_actor;
  if v_role is null then return 'not_authorised'; end if;
  if v_inc.status <> 'open' then return 'already_' || v_inc.status; end if;
  update public.incidents set status = 'acknowledged', acknowledged_at = now(), acknowledged_by = p_actor
    where id = p_incident;
  perform public._audit(p_actor, p_channel, v_inc.site_id, 'incident', p_incident, 'acknowledged');
  perform public._notify('incident_acknowledged', v_inc.site_id, 'incident', p_incident, p_incident,
    public._incident_data(p_incident) || jsonb_build_object(
      'by', coalesce((select full_name from public.profiles where id = p_actor), '')),
    array['admin', 'operator'], p_actor);
  return 'ok';
end;
$$;

-- 4. Assigned: the technician, the owner/operator and administrators ---------------------------------------------------
create or replace function public._assign(p_incident uuid, p_actor uuid, p_technician uuid, p_channel public.action_channel)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_inc public.incidents;
  v_role public.member_role;
  v_tech_role public.member_role;
  v_tech_name text;
begin
  select * into v_inc from public.incidents where id = p_incident for update;
  if v_inc.id is null then return 'not_found'; end if;
  select role into v_role from public.site_members where site_id = v_inc.site_id and user_id = p_actor;
  if v_role is null then return 'not_authorised'; end if;
  select role into v_tech_role from public.site_members where site_id = v_inc.site_id and user_id = p_technician;
  if v_tech_role is distinct from 'technician' then return 'not_a_technician'; end if;
  if v_role = 'technician' and p_technician <> p_actor then return 'not_authorised'; end if;
  if v_inc.status not in ('open', 'acknowledged', 'assigned') then return 'already_' || v_inc.status; end if;
  update public.incidents set status = 'assigned', assigned_to = p_technician, assigned_at = now(),
    acknowledged_at = coalesce(acknowledged_at, now()), acknowledged_by = coalesce(acknowledged_by, p_actor)
    where id = p_incident;
  if v_inc.status = 'open' then
    perform public._audit(p_actor, p_channel, v_inc.site_id, 'incident', p_incident, 'acknowledged');
  end if;
  select full_name into v_tech_name from public.profiles where id = p_technician;
  perform public._audit(p_actor, p_channel, v_inc.site_id, 'incident', p_incident, 'assigned',
    jsonb_build_object('technician', v_tech_name));
  perform public._notify('incident_assigned', v_inc.site_id, 'incident', p_incident, p_incident,
    public._incident_data(p_incident) || jsonb_build_object('technician_id', p_technician,
      'dedupe', p_technician::text),
    array['technician', 'operator', 'admin'], p_actor);
  return 'ok';
end;
$$;

-- 5. Flow restored (verified by readings or a qualified check): administrators, owner/operator, committee and the
--    assigned technician (no technician when nobody was assigned) -----------------------------------------------------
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
    public._incident_data(v_inc.id) || jsonb_build_object('technician_id', v_inc.assigned_to),
    case when v_inc.assigned_to is null then array['admin', 'operator', 'committee']
         else array['admin', 'operator', 'committee', 'technician'] end,
    p_actor);
  perform public._notify_service_restored(v_inc.id);
end;
$$;

-- 6. Closed: administrators, owner/operator and the assigned technician ----------------------------------------------
create or replace function public._close(p_incident uuid, p_actor uuid, p_outcome public.incident_outcome, p_reason text,
  p_channel public.action_channel) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_inc public.incidents;
  v_role public.member_role;
begin
  select * into v_inc from public.incidents where id = p_incident for update;
  if v_inc.id is null then return 'not_found'; end if;
  select role into v_role from public.site_members where site_id = v_inc.site_id and user_id = p_actor;
  if v_role is null or v_role = 'technician' then return 'not_authorised'; end if;
  if v_inc.status = 'closed' then return 'already_closed'; end if;
  if coalesce(trim(p_reason), '') = '' then return 'reason_required'; end if;
  -- A repaired fault can only be closed after recovery is verified (telemetry or qualified manual check).
  if p_outcome = 'fault_repaired' and v_inc.status <> 'recovered' then return 'recovery_not_verified'; end if;
  update public.incidents set status = 'closed', closed_at = now(), closed_by = p_actor, outcome = p_outcome,
    close_reason = left(p_reason, 500) where id = p_incident;
  perform public._audit(p_actor, p_channel, v_inc.site_id, 'incident', p_incident, 'closed',
    jsonb_build_object('outcome', p_outcome, 'reason', left(p_reason, 500)));
  perform public._notify('incident_closed', v_inc.site_id, 'incident', p_incident, p_incident,
    public._incident_data(p_incident) || jsonb_build_object(
      'technician_id', v_inc.assigned_to,
      'outcome', case p_outcome when 'fault_repaired' then 'fault repaired' when 'false_alarm' then 'false alarm'
                     else 'no action needed' end,
      'outcome_sw', case p_outcome when 'fault_repaired' then 'hitilafu imerekebishwa' when 'false_alarm' then 'tahadhari ya uongo'
                     else 'hakuna hatua iliyohitajika' end),
    case when v_inc.assigned_to is null then array['admin', 'operator']
         else array['admin', 'operator', 'technician'] end,
    p_actor);
  perform public._notify_service_restored(p_incident);
  return 'ok';
end;
$$;

-- 7. Wording ----------------------------------------------------------------------------------------------------------
-- New rows: the acknowledged event, and administrator wording for assigned and flow restored (they used the
-- operator's in-app-only wording before). Existing rows are never overwritten.
insert into public.notification_templates (event_type, audience, locale, title, body, channels, description) values
  ('incident_acknowledged', 'admin', 'en', '{reference}: acknowledged',
   E'AquaSentinel {reference}\nSite: {site}\nAlert: {alert}\nStatus: acknowledged by {by}. Next: assign a technician.',
   array['inapp', 'sms', 'push'], 'Someone has taken responsibility for an alert, for administrators.'),
  ('incident_acknowledged', 'admin', 'sw', '{reference}: imepokelewa',
   E'AquaSentinel {reference}\nEneo: {site}\nTahadhari: {alert}\nHali: imepokelewa na {by}. Hatua: mtume fundi.',
   array['inapp', 'sms', 'push'], 'Someone has taken responsibility for an alert, for administrators.'),
  ('incident_acknowledged', 'operator', 'en', '{reference}: acknowledged',
   E'AquaSentinel {reference}\nSite: {site}\nAlert: {alert}\nStatus: acknowledged by {by}. Reply 2 to assign a technician.',
   array['inapp', 'sms', 'push'], 'Someone has taken responsibility for an alert, for the owner/operator.'),
  ('incident_acknowledged', 'operator', 'sw', '{reference}: imepokelewa',
   E'AquaSentinel {reference}\nEneo: {site}\nTahadhari: {alert}\nHali: imepokelewa na {by}. Jibu 2 kumtuma fundi.',
   array['inapp', 'sms', 'push'], 'Someone has taken responsibility for an alert, for the owner/operator.'),
  ('incident_assigned', 'admin', 'en', '{reference}: technician assigned',
   E'AquaSentinel {reference}\nSite: {site}\nAlert: {alert}\nStatus: assigned to {technician}. Next: wait for the repair.',
   array['inapp', 'sms', 'push'], 'Who is fixing it, for administrators.'),
  ('incident_assigned', 'admin', 'sw', '{reference}: fundi amepewa',
   E'AquaSentinel {reference}\nEneo: {site}\nTahadhari: {alert}\nHali: amepewa fundi {technician}. Hatua: subiri marekebisho.',
   array['inapp', 'sms', 'push'], 'Who is fixing it, for administrators.'),
  ('incident_recovered', 'admin', 'en', '{reference}: flow restored',
   E'AquaSentinel {reference}\nSite: {site}\nStatus: flow restored and verified. Next: close the incident (reply 3).',
   array['inapp', 'sms', 'push'], 'Recovery verified, for administrators.'),
  ('incident_recovered', 'admin', 'sw', '{reference}: maji yamerejea',
   E'AquaSentinel {reference}\nEneo: {site}\nHali: maji yamerejea na kuthibitishwa. Hatua: funga tukio (jibu 3).',
   array['inapp', 'sms', 'push'], 'Recovery verified, for administrators.')
on conflict (event_type, audience, locale) do nothing;

-- Administrators: SMS for every incident change, with the details they need. Only rows still holding the original
-- wording and channels from 20261216232058_notifications.sql are changed.
update public.notification_templates set
  body = E'AquaSentinel {reference}\nSite: {site}\nAlert: {alert}\n{evidence}\nStatus: open, operator alerted. Reply 1 Ack, 2 Assign tech, 3 Resolved',
  channels = array['inapp', 'sms', 'push'],
  description = 'Every new alert, for administrators.'
where event_type = 'incident_detected' and audience = 'admin' and locale = 'en'
  and body = '{reference} at {site}: {alert}. The operator and technicians have been alerted.'
  and channels = array['inapp', 'push'];
update public.notification_templates set
  body = E'AquaSentinel {reference}\nEneo: {site}\nTahadhari: {alert}\n{evidence}\nHali: wazi, mwendeshaji amearifiwa. Jibu 1 Kupokea, 2 Kumtuma fundi, 3 Imetatuliwa',
  channels = array['inapp', 'sms', 'push'],
  description = 'Every new alert, for administrators.'
where event_type = 'incident_detected' and audience = 'admin' and locale = 'sw'
  and body = '{reference} katika {site}: {alert}. Mwendeshaji na mafundi wamearifiwa.'
  and channels = array['inapp', 'push'];

-- Owner/operator and administrators: assigned and closed also by SMS and push (they were in the app only).
update public.notification_templates set channels = array['inapp', 'sms', 'push']
where ((event_type = 'incident_assigned' and audience = 'operator')
    or (event_type = 'incident_closed' and audience in ('operator', 'admin')))
  and channels = array['inapp'];
