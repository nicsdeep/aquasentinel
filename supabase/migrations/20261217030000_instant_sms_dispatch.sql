-- Instant notification dispatch, measurable delivery stages, plain SMS wording and replies on the incident timeline
-- (owner's request, 17 Dec 2026). Expand-only: two new nullable columns, redefined functions with the same signatures,
-- new trigger functions and triggers, and template rows the platform administrator has never edited. No data removed.
--
-- Measured before this change (live, 17 Dec 01:45-01:48 UTC): event -> handed to Africa's Talking 52-98 s (the
-- once-a-minute pg_cron tick), Africa's Talking -> phone 2.3-4.1 s. The tick was the delay.
--
-- 1. Event-driven: queuing an SMS (or a push) calls /api/sms/dispatch through pg_net at once. pg_net sends the request
--    only after the transaction commits, so the route always sees the new rows. One call per transaction.
--    The pg_cron tick stays, every minute, as the safety net for retries and for anything the instant call missed.
--    Local and CI databases unschedule the tick (seed.sql); the instant call follows the same switch, so tests never
--    call production.
-- 2. Stages: sms_messages.dispatched_at (claimed by the sender) and sent_at (accepted by Africa's Talking), beside the
--    existing created_at (queued) and delivered_at (Africa's Talking's delivery report). Event time is the
--    notification's created_at.
-- 3. Wording: concise, role-specific EN + SW messages (reference, place, problem, status, one action). No reply
--    instructions until two-way SMS is live (no inbound number yet). Only rows never edited by the administrator
--    (updated_by is null) are rewritten.
-- 4. A reply (SMS or in the app) about an incident is also written to the incident's audit trail, so it shows in the
--    incident timeline (incident_timeline reads audit_log).

-- 1. Delivery stages ------------------------------------------------------------------------------------------------
alter table public.sms_messages
  add column dispatched_at timestamptz,
  add column sent_at timestamptz;
comment on column public.sms_messages.dispatched_at is 'When the sender last claimed this SMS to hand it to Africa''s Talking.';
comment on column public.sms_messages.sent_at is 'When Africa''s Talking accepted this SMS (not delivery: see delivered_at).';

create or replace function public.sms_claim_outbound(p_limit integer default 20)
returns table (id uuid, phone text, body text)
language sql security definer set search_path = '' as $$
  with picked as (
    select m.id from public.sms_messages m
    where m.direction = 'outbound' and m.status = 'queued' and not m.is_simulated and m.channel = 'sms'
      and m.attempts < 3
      and m.created_at > now() - interval '24 hours'
      and (m.claimed_at is null or m.claimed_at < now() - interval '2 minutes')
    order by m.created_at
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
    for update of m skip locked
  ), claimed as (
    update public.sms_messages m
    set claimed_at = now(), dispatched_at = clock_timestamp(), attempts = m.attempts + 1
    from picked where m.id = picked.id
    returning m.id, m.profile_id, m.contact_id, m.body
  )
  select c.id, coalesce(p.phone_e164, ct.phone_e164), c.body
  from claimed c left join public.profiles p on p.id = c.profile_id
  left join public.community_contacts ct on ct.id = c.contact_id;
$$;

create or replace function public.sms_record_send(p_id uuid, p_ok boolean, p_provider_id text, p_error text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.sms_messages;
begin
  select * into v from public.sms_messages where id = p_id and status = 'queued' for update;
  if not found then return; end if;
  if p_ok then
    update public.sms_messages
    set status = 'sent', provider_message_id = nullif(p_provider_id, ''), error = null, claimed_at = null,
        sent_at = clock_timestamp()
    where id = p_id;
  else
    update public.sms_messages
    set status = case when v.attempts >= 3 then 'failed'::public.sms_status else 'queued'::public.sms_status end,
        error = left(coalesce(p_error, 'Not sent'), 200),
        claimed_at = case when v.attempts >= 3 then claimed_at end
    where id = p_id;
  end if;
  perform public._audit(null, 'system', v.site_id, 'sms_messages', p_id,
    case when p_ok then 'sms_sent' else 'sms_send_failed' end,
    jsonb_build_object('attempt', v.attempts, 'provider', 'africas_talking'));
end;
$$;

-- 2. Dispatch at once -----------------------------------------------------------------------------------------------
create function public._dispatch_now() returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- Same switch as the safety-net tick: no tick scheduled (local, CI) means no outside call.
  if not exists (select 1 from cron.job where jobname = 'aquasentinel-sms-dispatch' and active) then return; end if;
  -- One call per transaction: everything queued by one event goes in the same batch.
  if current_setting('aquasentinel.dispatch_requested', true) = 'yes' then return; end if;
  perform set_config('aquasentinel.dispatch_requested', 'yes', true);
  perform net.http_post(
    url := 'https://ifsl.vercel.app/api/sms/dispatch',
    body := '{}'::jsonb,
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 10000);
end;
$$;

create function public._dispatch_on_queue() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public._dispatch_now();
  return null;
end;
$$;

-- A new real SMS, or a failed one put back in the queue by "Send again".
create trigger sms_dispatch_on_insert after insert on public.sms_messages
  for each row when (new.direction = 'outbound' and new.channel = 'sms' and new.status = 'queued' and not new.is_simulated)
  execute function public._dispatch_on_queue();
create trigger sms_dispatch_on_requeue after update of status on public.sms_messages
  for each row when (new.direction = 'outbound' and new.channel = 'sms' and new.status = 'queued'
                     and old.status is distinct from 'queued' and not new.is_simulated)
  execute function public._dispatch_on_queue();
-- A new phone notification (web push) waiting to be sent.
create trigger push_dispatch_on_insert after insert on public.notifications
  for each row when (new.push_status = 'pending')
  execute function public._dispatch_on_queue();

-- 3. Replies on the incident timeline -------------------------------------------------------------------------------
create function public._audit_incident_reply() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public._audit(new.profile_id, case when new.channel = 'sms' then 'sms'::public.action_channel
                                             else 'web'::public.action_channel end,
    new.site_id, 'incident', new.incident_id, 'reply_received',
    jsonb_build_object('text', left(new.body, 160), 'from', coalesce(nullif(new.phone_masked, ''), 'app'),
      'contact', new.contact_id is not null));
  return null;
end;
$$;
create trigger sms_reply_on_incident_timeline after insert on public.sms_messages
  for each row when (new.direction = 'inbound' and new.incident_id is not null)
  execute function public._audit_incident_reply();

revoke all on function public._dispatch_now(), public._dispatch_on_queue(), public._audit_incident_reply()
  from public, anon, authenticated;

-- 4. Wording: short, plain, role-specific, no reply instructions -------------------------------------------------------
-- Only rows the platform administrator never edited (updated_by is null).
create function pg_temp.set_template(p_event text, p_audience text, p_locale text, p_title text, p_body text)
returns void language sql as $$
  update public.notification_templates set title = p_title, body = p_body, updated_at = now()
  where event_type = p_event and audience = p_audience and locale = p_locale and updated_by is null;
$$;

-- New alert
select pg_temp.set_template('incident_detected', 'admin', 'en', '{reference}: {alert}',
  E'AquaSentinel ALERT {reference}\n{site}: {alert}\nStatus: Open\nAction: Make sure the operator responds.');
select pg_temp.set_template('incident_detected', 'admin', 'sw', '{reference}: {alert}',
  E'AquaSentinel TAHADHARI {reference}\n{site}: {alert}\nHali: Wazi\nHatua: Hakikisha mwendeshaji anashughulikia.');
select pg_temp.set_template('incident_detected', 'operator', 'en', '{reference}: {alert}',
  E'AquaSentinel ALERT {reference}\n{site}: {alert}\nStatus: Open\nAction: Send a technician to check.');
select pg_temp.set_template('incident_detected', 'operator', 'sw', '{reference}: {alert}',
  E'AquaSentinel TAHADHARI {reference}\n{site}: {alert}\nHali: Wazi\nHatua: Tuma fundi akague.');
select pg_temp.set_template('incident_detected', 'technician', 'en', '{reference}: {alert}',
  E'AquaSentinel ALERT {reference}\n{site}: {alert}\nStatus: Open\nAction: {action}');
select pg_temp.set_template('incident_detected', 'technician', 'sw', '{reference}: {alert}',
  E'AquaSentinel TAHADHARI {reference}\n{site}: {alert}\nHali: Wazi\nHatua: {action}');

-- Acknowledged
select pg_temp.set_template('incident_acknowledged', 'admin', 'en', '{reference}: acknowledged',
  E'AquaSentinel {reference}\n{site}: {alert}\nStatus: Acknowledged by {by}\nNext: A technician will be assigned.');
select pg_temp.set_template('incident_acknowledged', 'admin', 'sw', '{reference}: imepokelewa',
  E'AquaSentinel {reference}\n{site}: {alert}\nHali: Imepokelewa na {by}\nHatua: Fundi atapewa kazi.');
select pg_temp.set_template('incident_acknowledged', 'operator', 'en', '{reference}: acknowledged',
  E'AquaSentinel {reference}\n{site}: {alert}\nStatus: Acknowledged by {by}\nAction: Assign a technician.');
select pg_temp.set_template('incident_acknowledged', 'operator', 'sw', '{reference}: imepokelewa',
  E'AquaSentinel {reference}\n{site}: {alert}\nHali: Imepokelewa na {by}\nHatua: Mpe fundi kazi.');

-- Assigned
select pg_temp.set_template('incident_assigned', 'technician', 'en', '{reference}: assigned to you',
  E'AquaSentinel JOB {reference}\n{site}: {alert}\nAssigned to you.\nAction: {action}');
select pg_temp.set_template('incident_assigned', 'technician', 'sw', '{reference}: umepewa kazi',
  E'AquaSentinel KAZI {reference}\n{site}: {alert}\nUmepewa kazi hii.\nHatua: {action}');
select pg_temp.set_template('incident_assigned', 'operator', 'en', '{reference}: technician assigned',
  E'AquaSentinel {reference}\n{site}: {alert}\nStatus: {technician} is on the job\nNext: Wait for the repair.');
select pg_temp.set_template('incident_assigned', 'operator', 'sw', '{reference}: fundi amepewa',
  E'AquaSentinel {reference}\n{site}: {alert}\nHali: Fundi {technician} anashughulikia\nHatua: Subiri marekebisho.');
select pg_temp.set_template('incident_assigned', 'admin', 'en', '{reference}: technician assigned',
  E'AquaSentinel {reference}\n{site}: {alert}\nStatus: {technician} is on the job\nNext: Wait for the repair.');
select pg_temp.set_template('incident_assigned', 'admin', 'sw', '{reference}: fundi amepewa',
  E'AquaSentinel {reference}\n{site}: {alert}\nHali: Fundi {technician} anashughulikia\nHatua: Subiri marekebisho.');

-- Flow restored
select pg_temp.set_template('incident_recovered', 'admin', 'en', '{reference}: water restored',
  E'AquaSentinel {reference}\n{site}: Water is flowing again\nStatus: Restored and verified\nAction: Close the incident in AquaSentinel.');
select pg_temp.set_template('incident_recovered', 'admin', 'sw', '{reference}: maji yamerejea',
  E'AquaSentinel {reference}\n{site}: Maji yanatiririka tena\nHali: Yamerejea na kuthibitishwa\nHatua: Funga tukio katika AquaSentinel.');
select pg_temp.set_template('incident_recovered', 'operator', 'en', '{reference}: water restored',
  E'AquaSentinel {reference}\n{site}: Water is flowing again\nStatus: Restored and verified\nAction: Close the incident in AquaSentinel.');
select pg_temp.set_template('incident_recovered', 'operator', 'sw', '{reference}: maji yamerejea',
  E'AquaSentinel {reference}\n{site}: Maji yanatiririka tena\nHali: Yamerejea na kuthibitishwa\nHatua: Funga tukio katika AquaSentinel.');
select pg_temp.set_template('incident_recovered', 'technician', 'en', '{reference}: water restored',
  E'AquaSentinel {reference}\n{site}: Water is flowing again\nStatus: Restored and verified. Thank you.');
select pg_temp.set_template('incident_recovered', 'technician', 'sw', '{reference}: maji yamerejea',
  E'AquaSentinel {reference}\n{site}: Maji yanatiririka tena\nHali: Yamerejea na kuthibitishwa. Asante.');

-- Closed
select pg_temp.set_template('incident_closed', 'admin', 'en', '{reference}: closed',
  E'AquaSentinel {reference}\n{site}: {alert}\nStatus: Closed ({outcome})\nNo action needed.');
select pg_temp.set_template('incident_closed', 'admin', 'sw', '{reference}: imefungwa',
  E'AquaSentinel {reference}\n{site}: {alert}\nHali: Imefungwa ({outcome})\nHakuna hatua inayohitajika.');
select pg_temp.set_template('incident_closed', 'operator', 'en', '{reference}: closed',
  E'AquaSentinel {reference}\n{site}: {alert}\nStatus: Closed ({outcome})\nNo action needed.');
select pg_temp.set_template('incident_closed', 'operator', 'sw', '{reference}: imefungwa',
  E'AquaSentinel {reference}\n{site}: {alert}\nHali: Imefungwa ({outcome})\nHakuna hatua inayohitajika.');

-- Community service notices (no reply instruction)
select pg_temp.set_template('service_disruption', 'community', 'en', 'Water service notice',
  'AquaSentinel: Water at {site} may be interrupted. Our team is working on it. We will tell you when it is back.');
select pg_temp.set_template('service_disruption', 'community', 'sw', 'Taarifa ya huduma ya maji',
  'AquaSentinel: Maji katika {site} yanaweza kukatika. Timu inashughulikia. Tutakujulisha yakirejea.');
