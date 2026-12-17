-- allow-destructive: removes a person's own push address when they turn notifications off or the push service reports it gone (owner confirmed 17 Dec 2026)
-- Unified two-way notifications (owner decision, 17 Dec 2026). Expand-only: new tables, new columns, new functions and
-- redefined internal functions with the same signatures. No data is removed.
--
-- One engine for every module: public._notify(). Every event creates one persistent notification per recipient
-- (the in-app message) and queues its channel deliveries: SMS through Africa's Talking (sms_messages, unchanged
-- statuses: "delivered" only on the provider's report) and web push (push_status, "sent" at most: browsers give no
-- delivery receipt). Replies by SMS and in the app go through one handler, public._handle_reply(), which checks the
-- sender's role before any action. SMS never controls a pump.
--
-- Recipients by audience:
--   admin      site administrators (the platform administrator is admin on every site)
--   operator   owner / operator
--   committee  water committee (uses the operator wording)
--   technician the assigned technician, or every technician of the site
--   community  community contacts (people without an account) who gave consent and did not opt out; SMS only
-- Accounts that are not active are never notified, and nobody is notified of their own action.

-- 1. Community contacts -------------------------------------------------------------------------------------------
create table public.community_contacts (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites (id) on delete cascade,
  full_name text check (full_name is null or length(full_name) between 1 and 80),
  phone_e164 text not null check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  phone_masked text generated always as (left(phone_e164, 4) || repeat('•', greatest(length(phone_e164) - 7, 0)) || right(phone_e164, 3)) stored,
  locale text not null default 'sw' check (locale in ('en', 'sw')),
  consent_at timestamptz not null default now(),
  consent_source text not null check (length(consent_source) between 2 and 120),
  opted_out_at timestamptz,
  added_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (site_id, phone_e164)
);
comment on table public.community_contacts is
  'People without an AquaSentinel account who agreed to receive water service SMS for one site. Reply STOP/ACHA opts out.';

-- 2. Notifications ------------------------------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null,
  event_type text not null check (event_type ~ '^[a-z_]{3,40}$'),
  site_id uuid not null references public.sites (id) on delete cascade,
  entity text,
  entity_id uuid,
  incident_id uuid references public.incidents (id) on delete set null,
  recipient_profile_id uuid references public.profiles (id) on delete cascade,
  recipient_contact_id uuid references public.community_contacts (id) on delete cascade,
  audience text not null check (audience in ('admin', 'operator', 'committee', 'technician', 'community')),
  locale text not null check (locale in ('en', 'sw')),
  severity text not null default 'info' check (severity in ('info', 'warning', 'needs_attention')),
  title text not null check (length(title) <= 120),
  body text not null check (length(body) <= 480),
  channels text[] not null check (channels <@ array['inapp', 'sms', 'push']::text[]),
  push_status text not null default 'none' check (push_status in ('none', 'pending', 'sent', 'failed')),
  push_attempts smallint not null default 0,
  push_claimed_at timestamptz,
  dedupe_key text not null unique,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  read_at timestamptz,
  acknowledged_at timestamptz,
  check ((recipient_profile_id is null) <> (recipient_contact_id is null))
);
create index notifications_recipient on public.notifications (recipient_profile_id, created_at desc);
create index notifications_site_time on public.notifications (site_id, created_at desc);
create index notifications_event on public.notifications (event_id);
create index notifications_push_queue on public.notifications (created_at) where push_status = 'pending';
comment on table public.notifications is
  'One row per recipient per event, from the one notification engine (_notify). The in-app message and the parent of SMS and push deliveries.';

-- 3. Message templates ----------------------------------------------------------------------------------------------
create table public.notification_templates (
  event_type text not null check (event_type ~ '^[a-z_]{3,40}$'),
  audience text not null check (audience in ('admin', 'operator', 'technician', 'community')),
  locale text not null check (locale in ('en', 'sw')),
  title text not null check (length(title) between 1 and 120),
  body text not null check (length(body) between 1 and 400),
  channels text[] not null check (channels <@ array['inapp', 'sms', 'push']::text[] and cardinality(channels) > 0),
  description text not null,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (event_type, audience, locale),
  check (audience <> 'community' or channels = array['sms']::text[])
);
comment on table public.notification_templates is
  'Wording of every notification, per event, audience and language. {placeholders} are filled by _notify. Edited only by the platform administrator.';

-- 4. Web push subscriptions -----------------------------------------------------------------------------------------
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  p256dh text not null check (length(p256dh) <= 200),
  auth text not null check (length(auth) <= 100),
  created_at timestamptz not null default now(),
  last_ok_at timestamptz
);
create index push_subscriptions_profile on public.push_subscriptions (profile_id);
comment on table public.push_subscriptions is 'Browser push subscriptions; written only by the server route for the signed-in person.';

-- 5. sms_messages: the delivery log for SMS and the record of app replies ------------------------------------------
alter table public.sms_messages
  add column notification_id uuid references public.notifications (id) on delete set null,
  add column contact_id uuid references public.community_contacts (id) on delete set null,
  add column channel text not null default 'sms' check (channel in ('sms', 'app'));
create index sms_notification on public.sms_messages (notification_id) where notification_id is not null;
comment on column public.sms_messages.channel is 'sms: a real or demo SMS. app: a reply typed in the app (never texted).';

-- 6. RLS and privileges ---------------------------------------------------------------------------------------------
alter table public.community_contacts enable row level security;
alter table public.notifications enable row level security;
alter table public.notification_templates enable row level security;
alter table public.push_subscriptions enable row level security;

-- Managers of a site: administrator, owner/operator, water committee.
create function public._is_site_manager(p_site uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.site_role(p_site) in ('admin', 'operator', 'committee'), false);
$$;
grant execute on function public._is_site_manager(uuid) to authenticated;

create policy "Managers read their site's contacts" on public.community_contacts for select to authenticated
  using (public._is_site_manager(site_id));
create policy "Read own notifications, managers read their site's" on public.notifications for select to authenticated
  using ((recipient_profile_id = (select auth.uid()) and public._is_active_account()) or public._is_site_manager(site_id));
create policy "Active people read templates" on public.notification_templates for select to authenticated
  using (public._is_active_account());
create policy "Read own push subscriptions" on public.push_subscriptions for select to authenticated
  using (profile_id = (select auth.uid()));

grant select (id, site_id, full_name, phone_masked, locale, consent_at, consent_source, opted_out_at, added_by, created_at)
  on public.community_contacts to authenticated;
grant select on public.notifications, public.notification_templates to authenticated;
grant select (id, profile_id, created_at, last_ok_at) on public.push_subscriptions to authenticated;

alter publication supabase_realtime add table public.notifications, public.community_contacts, public.notification_templates;

-- 7. Templates (today's wording, moved out of code) ----------------------------------------------------------------
insert into public.notification_templates (event_type, audience, locale, title, body, channels, description) values
  ('incident_detected', 'operator', 'en', '{reference}: {alert}',
   E'AquaSentinel {reference}\nSite: {site}\nAlert: {alert}\n{evidence}\nReply 1 Ack, 2 Assign tech, 3 Resolved',
   array['inapp', 'sms', 'push'], 'A new alert or reported problem, for the owner/operator and water committee.'),
  ('incident_detected', 'operator', 'sw', '{reference}: {alert}',
   E'AquaSentinel {reference}\nEneo: {site}\nTahadhari: {alert}\n{evidence}\nJibu 1 Kupokea, 2 Kumtuma fundi, 3 Imetatuliwa',
   array['inapp', 'sms', 'push'], 'A new alert or reported problem, for the owner/operator and water committee.'),
  ('incident_detected', 'technician', 'en', '{reference}: {alert}',
   E'AquaSentinel {reference}\nSite: {site}\nAlert: {alert}\n{evidence}\nCheck: {action}\nReply 2 to take the job',
   array['inapp', 'sms', 'push'], 'A new alert, with the technical check to make.'),
  ('incident_detected', 'technician', 'sw', '{reference}: {alert}',
   E'AquaSentinel {reference}\nEneo: {site}\nTahadhari: {alert}\n{evidence}\nKagua: {action}\nJibu 2 kuchukua kazi',
   array['inapp', 'sms', 'push'], 'A new alert, with the technical check to make.'),
  ('incident_detected', 'admin', 'en', '{reference}: {alert}',
   '{reference} at {site}: {alert}. The operator and technicians have been alerted.',
   array['inapp', 'push'], 'Oversight of urgent alerts, for administrators.'),
  ('incident_detected', 'admin', 'sw', '{reference}: {alert}',
   '{reference} katika {site}: {alert}. Mwendeshaji na mafundi wamearifiwa.',
   array['inapp', 'push'], 'Oversight of urgent alerts, for administrators.'),
  ('service_disruption', 'community', 'en', 'Water service notice',
   'AquaSentinel: water at {site} may be interrupted. The team is working on it. Reply WATER for the latest status.',
   array['sms'], 'Plain service notice for community contacts when an urgent problem may stop the water.'),
  ('service_disruption', 'community', 'sw', 'Taarifa ya huduma ya maji',
   'AquaSentinel: maji katika {site} yanaweza kukatika. Timu inashughulikia. Jibu MAJI kujua hali ya sasa.',
   array['sms'], 'Plain service notice for community contacts when an urgent problem may stop the water.'),
  ('service_restored', 'community', 'en', 'Water service restored',
   'AquaSentinel: water at {site} is back to normal. Thank you for your patience.',
   array['sms'], 'Sent to community contacts who were told about an interruption, once it is over.'),
  ('service_restored', 'community', 'sw', 'Huduma ya maji imerejea',
   'AquaSentinel: maji katika {site} yamerejea kawaida. Asante kwa uvumilivu.',
   array['sms'], 'Sent to community contacts who were told about an interruption, once it is over.'),
  ('incident_assigned', 'technician', 'en', '{reference}: assigned to you',
   'AquaSentinel {reference}: assigned to you. Please inspect: {alert}.',
   array['inapp', 'sms', 'push'], 'A job assigned to a technician.'),
  ('incident_assigned', 'technician', 'sw', '{reference}: umepewa kazi',
   'AquaSentinel {reference}: umepewa kazi hii. Kagua: {alert}.',
   array['inapp', 'sms', 'push'], 'A job assigned to a technician.'),
  ('incident_assigned', 'operator', 'en', '{reference}: technician assigned',
   '{reference} is assigned to {technician}.', array['inapp'], 'Who is fixing it, for the owner/operator and committee.'),
  ('incident_assigned', 'operator', 'sw', '{reference}: fundi amepewa',
   '{reference} amepewa fundi {technician}.', array['inapp'], 'Who is fixing it, for the owner/operator and committee.'),
  ('incident_recovered', 'operator', 'en', '{reference}: flow restored',
   'AquaSentinel {reference}: flow restored. Reply 3 to close the incident.',
   array['inapp', 'sms', 'push'], 'Recovery verified; the incident can be closed.'),
  ('incident_recovered', 'operator', 'sw', '{reference}: maji yamerejea',
   'AquaSentinel {reference}: maji yamerejea. Jibu 3 kufunga tukio.',
   array['inapp', 'sms', 'push'], 'Recovery verified; the incident can be closed.'),
  ('incident_recovered', 'technician', 'en', '{reference}: flow restored',
   'AquaSentinel {reference}: flow restored. Thank you.', array['inapp', 'sms'], 'Recovery verified, for the technician.'),
  ('incident_recovered', 'technician', 'sw', '{reference}: maji yamerejea',
   'AquaSentinel {reference}: maji yamerejea. Asante.', array['inapp', 'sms'], 'Recovery verified, for the technician.'),
  ('incident_closed', 'operator', 'en', '{reference}: closed', '{reference} is closed: {outcome}.',
   array['inapp'], 'Closure record for the owner/operator and committee.'),
  ('incident_closed', 'operator', 'sw', '{reference}: imefungwa', '{reference} imefungwa: {outcome}.',
   array['inapp'], 'Closure record for the owner/operator and committee.'),
  ('incident_closed', 'admin', 'en', '{reference}: closed', '{reference} at {site} is closed: {outcome}.',
   array['inapp'], 'Closure record for administrators.'),
  ('incident_closed', 'admin', 'sw', '{reference}: imefungwa', '{reference} katika {site} imefungwa: {outcome}.',
   array['inapp'], 'Closure record for administrators.'),
  ('help_request', 'operator', 'en', 'Help requested', '{sender} asks for help at {site}: {text}',
   array['inapp', 'sms', 'push'], 'Someone replied HELP by SMS or in the app.'),
  ('help_request', 'operator', 'sw', 'Msaada unaombwa', '{sender} anaomba msaada katika {site}: {text}',
   array['inapp', 'sms', 'push'], 'Someone replied HELP by SMS or in the app.'),
  ('message_received', 'operator', 'en', 'New message', '{sender} ({site}): {text}',
   array['inapp', 'push'], 'A free-text reply, shown in the Communications inbox.'),
  ('message_received', 'operator', 'sw', 'Ujumbe mpya', '{sender} ({site}): {text}',
   array['inapp', 'push'], 'A free-text reply, shown in the Communications inbox.'),
  ('message_received', 'admin', 'en', 'New message', '{sender} ({site}): {text}',
   array['inapp'], 'A free-text reply, shown in the Communications inbox.'),
  ('message_received', 'admin', 'sw', 'Ujumbe mpya', '{sender} ({site}): {text}',
   array['inapp'], 'A free-text reply, shown in the Communications inbox.'),
  ('announcement', 'admin', 'en', '{title}', '{body}', array['inapp', 'push'], 'An announcement from a manager.'),
  ('announcement', 'admin', 'sw', '{title}', '{body}', array['inapp', 'push'], 'An announcement from a manager.'),
  ('announcement', 'operator', 'en', '{title}', '{body}', array['inapp', 'sms', 'push'], 'An announcement from a manager.'),
  ('announcement', 'operator', 'sw', '{title}', '{body}', array['inapp', 'sms', 'push'], 'An announcement from a manager.'),
  ('announcement', 'technician', 'en', '{title}', '{body}', array['inapp', 'sms', 'push'], 'An announcement from a manager.'),
  ('announcement', 'technician', 'sw', '{title}', '{body}', array['inapp', 'sms', 'push'], 'An announcement from a manager.'),
  ('announcement', 'community', 'en', '{title}', 'AquaSentinel: {title}. {body}', array['sms'], 'An announcement from a manager.'),
  ('announcement', 'community', 'sw', '{title}', 'AquaSentinel: {title}. {body}', array['sms'], 'An announcement from a manager.'),
  ('reply', 'operator', 'en', 'AquaSentinel', '{text}', array['inapp', 'sms'], 'The answer to a reply (commands, water status, reports).'),
  ('reply', 'operator', 'sw', 'AquaSentinel', '{text}', array['inapp', 'sms'], 'The answer to a reply (commands, water status, reports).'),
  ('reply', 'community', 'en', 'AquaSentinel', '{text}', array['sms'], 'The answer to a reply (water status, reports).'),
  ('reply', 'community', 'sw', 'AquaSentinel', '{text}', array['sms'], 'The answer to a reply (water status, reports).'),
  ('direct_message', 'operator', 'en', 'Message from {sender}', 'AquaSentinel ({sender}): {text}', array['inapp', 'sms', 'push'],
   'A manager''s answer to a message in the inbox.'),
  ('direct_message', 'operator', 'sw', 'Ujumbe kutoka kwa {sender}', 'AquaSentinel ({sender}): {text}', array['inapp', 'sms', 'push'],
   'A manager''s answer to a message in the inbox.'),
  ('direct_message', 'community', 'en', 'Message from {sender}', 'AquaSentinel ({sender}): {text}', array['sms'],
   'A manager''s answer to a message in the inbox.'),
  ('direct_message', 'community', 'sw', 'Ujumbe kutoka kwa {sender}', 'AquaSentinel ({sender}): {text}', array['sms'],
   'A manager''s answer to a message in the inbox.');

-- 8. The engine ------------------------------------------------------------------------------------------------------
-- {key} is replaced by p_data ->> key (or key_sw for Kiswahili when present). Unknown placeholders are removed.
create function public._render(p_text text, p_data jsonb, p_locale text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v text := p_text;
  k text;
begin
  for k in select jsonb_object_keys(coalesce(p_data, '{}'::jsonb)) loop
    if k !~ '_sw$' then
      v := replace(v, '{' || k || '}', coalesce(
        case when p_locale = 'sw' then p_data ->> (k || '_sw') end, p_data ->> k, ''));
    end if;
  end loop;
  return regexp_replace(v, '\{[a-z_]+\}', '', 'g');
end;
$$;

-- One SMS delivery row (queued for real sites; recorded as sent, never texted, on demonstration sites).
create function public._queue_sms(p_site uuid, p_incident uuid, p_notification uuid, p_profile uuid, p_contact uuid,
  p_body text, p_awaiting text default null, p_channel text default 'sms') returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_phone text;
  v_simulated boolean;
begin
  select is_simulated into v_simulated from public.sites where id = p_site;
  if p_channel = 'app' then
    -- An answer shown in the app: recorded for the conversation (and any YES confirmation), never texted.
    insert into public.sms_messages (site_id, incident_id, notification_id, profile_id, direction, channel, phone_masked,
      body, status, awaiting_confirmation, is_simulated)
    values (p_site, p_incident, p_notification, p_profile, 'outbound', 'app', '', left(p_body, 480), 'sent', p_awaiting,
      coalesce(v_simulated, false));
    return;
  end if;
  if p_contact is not null then
    select phone_e164 into v_phone from public.community_contacts where id = p_contact and opted_out_at is null;
  else
    select phone_e164 into v_phone from public.profiles where id = p_profile;
  end if;
  insert into public.sms_messages (site_id, incident_id, notification_id, profile_id, contact_id, direction, channel,
    phone_masked, body, status, awaiting_confirmation, is_simulated, error)
  values (p_site, p_incident, p_notification, p_profile, p_contact, 'outbound', 'sms', public.mask_phone(v_phone),
    left(p_body, 480),
    case when v_phone is null then 'failed'::public.sms_status
         when v_simulated then 'sent'::public.sms_status
         else 'queued'::public.sms_status end,
    p_awaiting, coalesce(v_simulated, false),
    case when v_phone is null then 'No phone number' end);
end;
$$;

-- Kept for compatibility: every SMS now goes through _queue_sms.
create or replace function public._send_sms(p_site uuid, p_incident uuid, p_profile uuid, p_body text,
  p_awaiting text default null) returns void
language sql security definer set search_path = '' as $$
  select public._queue_sms(p_site, p_incident, null, p_profile, null, p_body, p_awaiting);
$$;

create function public._notify(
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
    select null, c.id, c.locale, 'community'
    from public.community_contacts c
    where c.site_id = p_site and c.opted_out_at is null
      and (case when p_only_contact is not null then c.id = p_only_contact
           else p_only_profile is null and 'community' = any (p_audiences) end)
  loop
    -- Wording: the recipient's own audience and language first; committee uses the operator wording. Staff with no
    -- wording of their own for this event (the caller chose them) get the operator wording.
    t := null;
    select * into t from public.notification_templates nt
      where nt.event_type = p_event_type
        and nt.audience in (case r.audience when 'committee' then 'operator' else r.audience end,
                            case when r.audience <> 'community' then 'operator' end)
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

-- 9. Incident events through the engine ------------------------------------------------------------------------------
create function public._incident_data(p_incident uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'reference', i.reference, 'site', s.name,
    'alert', r.name, 'alert_sw', coalesce(r.name_sw, r.name),
    'evidence', public._evidence_text(i.evidence, 'en'), 'evidence_sw', public._evidence_text(i.evidence, 'sw'),
    'action', coalesce(i.evidence ->> 'recommended_action', r.recommended_action, ''),
    'technician', coalesce(t.full_name, ''))
  from public.incidents i join public.sites s on s.id = i.site_id join public.alert_rules r on r.id = i.rule_id
  left join public.profiles t on t.id = i.assigned_to
  where i.id = p_incident;
$$;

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
    public._incident_data(v_inc.id),
    case when v_inc.severity = 'needs_attention' then array['operator', 'technician', 'committee', 'admin']
         else array['operator', 'technician'] end,
    null, v_inc.severity::text);
  -- Community contacts hear only about urgent problems that may stop the water, never technical detail.
  if v_inc.severity = 'needs_attention' and v_condition is distinct from 'no_data' then
    perform public._notify('service_disruption', v_inc.site_id, 'incident', v_inc.id, v_inc.id,
      public._incident_data(v_inc.id), array['community'], null, 'needs_attention');
  end if;
end;
$$;

-- Tells community contacts the interruption is over, only if they were told about it (dedupe: at most once).
create function public._notify_service_restored(p_incident uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_site uuid;
begin
  select site_id into v_site from public.incidents where id = p_incident;
  if exists (select 1 from public.notifications where incident_id = p_incident and event_type = 'service_disruption') then
    perform public._notify('service_restored', v_site, 'incident', p_incident, p_incident,
      public._incident_data(p_incident), array['community']);
  end if;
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
    public._incident_data(v_inc.id), array['operator', 'technician'], p_actor);
  perform public._notify_service_restored(v_inc.id);
end;
$$;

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
    array['technician', 'operator', 'committee'], p_actor);
  return 'ok';
end;
$$;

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
      'outcome', case p_outcome when 'fault_repaired' then 'fault repaired' when 'false_alarm' then 'false alarm'
                     else 'no action needed' end,
      'outcome_sw', case p_outcome when 'fault_repaired' then 'hitilafu imerekebishwa' when 'false_alarm' then 'tahadhari ya uongo'
                     else 'hakuna hatua iliyohitajika' end),
    array['operator', 'committee', 'admin'], p_actor);
  perform public._notify_service_restored(p_incident);
  return 'ok';
end;
$$;

-- 10. Reporting a problem: one implementation for the app and SMS ---------------------------------------------------
create function public._report_problem(p_actor uuid, p_reporter text, p_site uuid, p_category text, p_note text,
  p_channel public.action_channel) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_rule public.alert_rules;
  v_active public.incidents;
  v_id uuid;
  v_ref text;
  v_note text := nullif(left(trim(coalesce(p_note, '')), 500), '');
  c record;
begin
  select * into c from (values
    ('no_water', 'No water at the taps', 'Hakuna maji kwenye mabomba', 'needs_attention'::public.severity,
     'Reported by a person. Possible pump, pipeline or storage problem; not confirmed until inspected.',
     'Check the pump, flow and storage readings, then inspect the pipeline.', 'IFSL brief §3.2: unreliable pumping and conveyance'),
    ('leak', 'Leak or burst pipe', 'Bomba linavuja au limepasuka', 'needs_attention',
     'Reported by a person. Possible leak or burst on the pipeline; not confirmed until inspected.',
     'If safe, isolate the section and send a technician to repair it.', 'IFSL brief §3.2: ageing pipelines'),
    ('pump_stopped', 'Pump not running', 'Pampu haifanyi kazi', 'needs_attention',
     'Reported by a person. Possible pump, power or controller fault; not confirmed until inspected.',
     'Check the pump power and controller, then send a technician.', 'IFSL brief §3.2: unreliable pumping systems'),
    ('storage', 'Storage too low or overflowing', 'Hifadhi ya maji iko chini au inafurika', 'warning',
     'Reported by a person. Demand, pumping or a float valve may be the cause.',
     'Check the storage level reading and inform water users if rationing is needed.', 'IFSL brief §3.2: lack of elevated storage'),
    ('solar', 'Solar panel damaged or dirty', 'Paneli ya jua imeharibika au ni chafu', 'warning',
     'Reported by a person. Dirty or damaged panels reduce pumping hours.',
     'Clean the panels and check them for damage and loose wiring.', 'IFSL brief §3.2: solar downtimes'),
    ('other', 'Other problem reported', 'Tatizo lingine limeripotiwa', 'warning',
     'Reported by a person; details in the report.', 'Read the report and decide who should inspect.',
     'Community reporting fallback (proposal)')
  ) as t(key, name, name_sw, severity, cause, action, ref) where t.key = p_category;
  if c.key is null then return jsonb_build_object('ok', false, 'error', 'unknown_category'); end if;

  select * into v_rule from public.alert_rules where site_id = p_site and category = p_category;
  if v_rule.id is null then
    insert into public.alert_rules (site_id, name, name_sw, explanation, metric, condition, threshold, sustain_minutes,
      severity, suspected_cause, recommended_action, problem_reference, category)
    values (p_site, c.name, c.name_sw, 'Opened when a person reports this problem from the app or by SMS.',
      null, 'manual', null, 1, c.severity, c.cause, c.action, c.ref, p_category)
    returning * into v_rule;
  end if;

  select * into v_active from public.incidents where rule_id = v_rule.id and status <> 'closed';
  if v_active.id is not null then
    perform public._audit(p_actor, p_channel, p_site, 'incident', v_active.id, 'additional_report',
      jsonb_build_object('reported_by', p_reporter, 'note', v_note));
    return jsonb_build_object('ok', true, 'result', 'added_to_existing', 'incident_id', v_active.id,
      'reference', v_active.reference);
  end if;

  insert into public.incidents (reference, site_id, rule_id, title, severity, evidence, detected_at, is_simulated)
  select 'AS-' || lpad(nextval('public.incident_reference_seq')::text, 4, '0'), p_site, v_rule.id, v_rule.name,
    v_rule.severity, jsonb_build_object('kind', 'manual', 'category', p_category, 'reported_by', p_reporter, 'note', v_note,
      'suspected_cause', v_rule.suspected_cause, 'recommended_action', v_rule.recommended_action,
      'rule_explanation', v_rule.explanation), now(), s.is_simulated
  from public.sites s where s.id = p_site
  returning id, reference into v_id, v_ref;
  perform public._audit(p_actor, p_channel, p_site, 'incident', v_id, 'reported',
    jsonb_build_object('reported_by', p_reporter, 'category', p_category, 'note', v_note));
  perform public._notify_incident(v_id);
  return jsonb_build_object('ok', true, 'result', 'created', 'incident_id', v_id, 'reference', v_ref);
end;
$$;

create or replace function public.report_problem(p_site uuid, p_category text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
begin
  if public.site_role(p_site) is null then return jsonb_build_object('ok', false, 'error', 'not_authorised'); end if;
  return public._report_problem(v_actor, (select full_name from public.profiles where id = v_actor), p_site,
    p_category, p_note, 'web');
end;
$$;

-- 11. Replies: one handler for SMS and the app -----------------------------------------------------------------------
-- Words people can send (English or Kiswahili). Numbers 1/2/3 and YES/NDIYO act on an incident and need a staff role.
create function public._handle_reply(p_profile uuid, p_contact uuid, p_site uuid, p_incident uuid, p_body text,
  p_channel public.action_channel, p_simulated boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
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

  if v_whole in ('1', '2', '3', 'YES', 'NDIYO') then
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
$$;

-- Inbound SMS: find the sender (an active account first, then a community contact) and their conversation.
create or replace function public._handle_inbound_sms(p_from text, p_body text, p_simulated boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_profile uuid;
  v_contact public.community_contacts;
  v_last_out public.sms_messages;
  v_site uuid;
  v_incident uuid;
begin
  select id into v_profile from public.profiles where phone_e164 = p_from and account_status = 'active';
  if v_profile is not null then
    select * into v_last_out from public.sms_messages
      where profile_id = v_profile and direction = 'outbound' and incident_id is not null
      order by created_at desc limit 1;
    if v_last_out.id is not null
       and exists (select 1 from public.site_members where site_id = v_last_out.site_id and user_id = v_profile) then
      v_site := v_last_out.site_id;
      v_incident := v_last_out.incident_id;
    else
      select site_id into v_site from public.site_members where user_id = v_profile order by created_at limit 1;
    end if;
    if v_site is null then return jsonb_build_object('ok', false, 'error', 'not_a_site_member'); end if;
    return public._handle_reply(v_profile, null, v_site, v_incident, p_body, 'sms', p_simulated);
  end if;

  select * into v_contact from public.community_contacts
    where phone_e164 = p_from and opted_out_at is null order by created_at desc limit 1;
  if v_contact.id is null then
    -- Unknown sender, or a contact who opted out: store nothing personal, reply nothing.
    return jsonb_build_object('ok', false, 'error', 'unknown_sender');
  end if;
  return public._handle_reply(null, v_contact.id, v_contact.site_id, null, p_body, 'sms', p_simulated);
end;
$$;

-- 12. App actions for every signed-in person -------------------------------------------------------------------------
create function public.notification_mark_read(p_ids uuid[] default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  if not public._is_active_account() then return 0; end if;
  update public.notifications set read_at = now()
    where recipient_profile_id = (select auth.uid()) and read_at is null and (p_ids is null or id = any (p_ids));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create function public.notification_acknowledge(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_n public.notifications;
  v_result text := 'ok';
begin
  select * into v_n from public.notifications where id = p_id and recipient_profile_id = (select auth.uid());
  if v_n.id is null or not public._is_active_account() then return 'not_found'; end if;
  if v_n.incident_id is not null and v_n.event_type = 'incident_detected' then
    v_result := public._acknowledge(v_n.incident_id, (select auth.uid()), 'web');
    if v_result like 'already_%' then v_result := 'ok'; end if;
  end if;
  if v_result = 'ok' then
    update public.notifications set acknowledged_at = coalesce(acknowledged_at, now()), read_at = coalesce(read_at, now())
      where id = p_id;
  end if;
  return v_result;
end;
$$;

create function public.notification_reply(p_id uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_n public.notifications;
begin
  select * into v_n from public.notifications where id = p_id and recipient_profile_id = (select auth.uid());
  if v_n.id is null or not public._is_active_account() then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if public.site_role(v_n.site_id) is null then return jsonb_build_object('ok', false, 'error', 'not_authorised'); end if;
  if length(trim(coalesce(p_body, ''))) = 0 or length(p_body) > 480 then
    return jsonb_build_object('ok', false, 'error', 'invalid_text');
  end if;
  update public.notifications set read_at = coalesce(read_at, now()) where id = p_id;
  return public._handle_reply((select auth.uid()), null, v_n.site_id, v_n.incident_id, p_body, 'web', false);
end;
$$;

-- 13. Communications actions for managers ----------------------------------------------------------------------------
create function public.comms_audience_counts(p_site uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public._is_site_manager(p_site) then jsonb_build_object(
    'admin', (select count(*) from public.site_members m join public.profiles p on p.id = m.user_id
              where m.site_id = p_site and m.role = 'admin' and p.account_status = 'active'),
    'operator', (select count(*) from public.site_members m join public.profiles p on p.id = m.user_id
                 where m.site_id = p_site and m.role = 'operator' and p.account_status = 'active'),
    'committee', (select count(*) from public.site_members m join public.profiles p on p.id = m.user_id
                  where m.site_id = p_site and m.role = 'committee' and p.account_status = 'active'),
    'technician', (select count(*) from public.site_members m join public.profiles p on p.id = m.user_id
                   where m.site_id = p_site and m.role = 'technician' and p.account_status = 'active'),
    'community', (select count(*) from public.community_contacts c where c.site_id = p_site and c.opted_out_at is null))
  end;
$$;

create function public.comms_send_announcement(p_site uuid, p_audiences text[], p_title_en text, p_body_en text,
  p_title_sw text, p_body_sw text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_event uuid;
  v_count int;
begin
  if not public._is_site_manager(p_site) then return jsonb_build_object('ok', false, 'error', 'not_authorised'); end if;
  if not public._recent_otp_sign_in() then return jsonb_build_object('ok', false, 'error', 'reauth_required'); end if;
  if p_audiences is null or cardinality(p_audiences) = 0
     or not (p_audiences <@ array['admin', 'operator', 'committee', 'technician', 'community']) then
    return jsonb_build_object('ok', false, 'error', 'invalid_audience');
  end if;
  if length(trim(coalesce(p_title_en, ''))) not between 1 and 80 or length(trim(coalesce(p_body_en, ''))) not between 1 and 300
     or length(trim(coalesce(p_title_sw, ''))) not between 1 and 80 or length(trim(coalesce(p_body_sw, ''))) not between 1 and 300 then
    return jsonb_build_object('ok', false, 'error', 'invalid_text');
  end if;
  v_event := public._notify('announcement', p_site, 'announcement', null, null,
    jsonb_build_object('title', trim(p_title_en), 'body', trim(p_body_en), 'title_sw', trim(p_title_sw), 'body_sw', trim(p_body_sw)),
    p_audiences, (select auth.uid()));
  select count(*) into v_count from public.notifications where event_id = v_event;
  return jsonb_build_object('ok', v_event is not null, 'error', case when v_event is null then 'no_recipients' end,
    'event_id', v_event, 'recipients', coalesce(v_count, 0));
end;
$$;

-- A manager answers a message from the inbox: by SMS when it came by SMS, in the app when it came from the app.
create function public.comms_reply(p_message uuid, p_text text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v public.sms_messages;
  v_event uuid;
begin
  select * into v from public.sms_messages where id = p_message;
  if v.id is null or v.direction <> 'inbound' or not public._is_site_manager(v.site_id) then return 'not_found'; end if;
  if length(trim(coalesce(p_text, ''))) not between 1 and 300 then return 'invalid_text'; end if;
  if v.contact_id is not null and exists (select 1 from public.community_contacts where id = v.contact_id and opted_out_at is not null) then
    return 'opted_out';
  end if;
  v_event := public._notify('direct_message', v.site_id, 'sms_messages', gen_random_uuid(), v.incident_id,
    jsonb_build_object('sender', (select full_name from public.profiles where id = (select auth.uid())), 'text', trim(p_text)),
    array[]::text[], (select auth.uid()), 'info', v.profile_id, v.contact_id, null,
    case when v.channel = 'app' then 'app' end);
  return case when v_event is null then 'not_delivered' else 'ok' end;
end;
$$;

create function public.comms_retry(p_sms uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v public.sms_messages;
begin
  select * into v from public.sms_messages where id = p_sms for update;
  if v.id is null or not public._is_site_manager(v.site_id) then return 'not_found'; end if;
  if v.direction <> 'outbound' or v.status <> 'failed' or v.is_simulated or v.channel <> 'sms' then return 'not_retryable'; end if;
  if v.profile_id is null and v.contact_id is null then return 'not_retryable'; end if;
  if v.contact_id is not null and exists (select 1 from public.community_contacts where id = v.contact_id and opted_out_at is not null) then
    return 'opted_out';
  end if;
  -- Alerts older than 24 hours are never sent (they would mislead); a manager sends a fresh announcement instead.
  if v.created_at < now() - interval '24 hours' then return 'too_old'; end if;
  update public.sms_messages set status = 'queued', attempts = 0, claimed_at = null, error = null where id = p_sms;
  perform public._audit((select auth.uid()), 'web', v.site_id, 'sms_messages', p_sms, 'sms_retry');
  return 'ok';
end;
$$;

create function public.comms_template_save(p_event_type text, p_audience text, p_locale text, p_title text, p_body text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_old public.notification_templates;
begin
  if not public._is_platform_admin() then return 'not_authorised'; end if;
  if not public._recent_otp_sign_in() then return 'reauth_required'; end if;
  select * into v_old from public.notification_templates
    where event_type = p_event_type and audience = p_audience and locale = p_locale for update;
  if v_old.event_type is null then return 'not_found'; end if;
  if length(trim(coalesce(p_title, ''))) not between 1 and 120 or length(trim(coalesce(p_body, ''))) not between 1 and 400 then
    return 'invalid_text';
  end if;
  update public.notification_templates set title = trim(p_title), body = trim(p_body), updated_by = (select auth.uid()),
    updated_at = now() where event_type = p_event_type and audience = p_audience and locale = p_locale;
  perform public._audit((select auth.uid()), 'web', null, 'notification_templates', null, 'template_updated',
    jsonb_build_object('event_type', p_event_type, 'audience', p_audience, 'locale', p_locale,
      'old_body', v_old.body, 'new_body', trim(p_body)));
  return 'ok';
end;
$$;

-- Add or change a community contact. A contact who opted out is re-enabled only by recording new consent here.
create function public.comms_contact_save(p_id uuid, p_site uuid, p_name text, p_phone text, p_locale text,
  p_consent_source text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_site uuid := p_site;
begin
  if p_id is not null then select site_id into v_site from public.community_contacts where id = p_id; end if;
  if v_site is null or not public._is_site_manager(v_site) then return jsonb_build_object('ok', false, 'error', 'not_authorised'); end if;
  if not public._recent_otp_sign_in() then return jsonb_build_object('ok', false, 'error', 'reauth_required'); end if;
  -- On a change the number may be left out (null) to keep the current one, which the screen never sees in full.
  if (p_id is null or p_phone is not null) and coalesce(p_phone, '') !~ '^\+[1-9][0-9]{7,14}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_phone');
  end if;
  if p_locale not in ('en', 'sw') then return jsonb_build_object('ok', false, 'error', 'invalid_language'); end if;
  if length(trim(coalesce(p_consent_source, ''))) < 2 then return jsonb_build_object('ok', false, 'error', 'consent_required'); end if;
  if p_phone is not null and exists (select 1 from public.community_contacts where site_id = v_site and phone_e164 = p_phone
             and (p_id is null or id <> p_id)) then
    return jsonb_build_object('ok', false, 'error', 'duplicate');
  end if;
  if p_id is null then
    insert into public.community_contacts (site_id, full_name, phone_e164, locale, consent_source, added_by)
    values (v_site, nullif(left(trim(coalesce(p_name, '')), 80), ''), p_phone, p_locale, left(trim(p_consent_source), 120),
      (select auth.uid()))
    returning id into v_id;
    perform public._audit((select auth.uid()), 'web', v_site, 'community_contacts', v_id, 'contact_added',
      jsonb_build_object('consent_source', left(trim(p_consent_source), 120)));
  else
    update public.community_contacts set full_name = nullif(left(trim(coalesce(p_name, '')), 80), ''),
      phone_e164 = coalesce(p_phone, phone_e164),
      locale = p_locale, consent_source = left(trim(p_consent_source), 120), consent_at = now(), opted_out_at = null
      where id = p_id returning id into v_id;
    perform public._audit((select auth.uid()), 'web', v_site, 'community_contacts', v_id, 'contact_updated',
      jsonb_build_object('consent_source', left(trim(p_consent_source), 120)));
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

create function public.comms_contact_opt_out(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_site uuid;
begin
  select site_id into v_site from public.community_contacts where id = p_id;
  if v_site is null or not public._is_site_manager(v_site) then return 'not_authorised'; end if;
  update public.community_contacts set opted_out_at = coalesce(opted_out_at, now()) where id = p_id;
  perform public._audit((select auth.uid()), 'web', v_site, 'community_contacts', p_id, 'opted_out');
  return 'ok';
end;
$$;

-- 14. Push delivery (server only) ------------------------------------------------------------------------------------
create function public.push_claim(p_limit integer default 50)
returns table (id uuid, title text, body text, url text, subscriptions jsonb)
language sql security definer set search_path = '' as $$
  with picked as (
    select n.id from public.notifications n
    where n.push_status = 'pending' and n.push_attempts < 3 and n.created_at > now() - interval '6 hours'
      and (n.push_claimed_at is null or n.push_claimed_at < now() - interval '2 minutes')
    order by n.created_at limit least(greatest(coalesce(p_limit, 50), 1), 100)
    for update of n skip locked
  ), claimed as (
    update public.notifications n set push_claimed_at = now(), push_attempts = n.push_attempts + 1
    from picked where n.id = picked.id
    returning n.id, n.title, n.body, n.incident_id, n.recipient_profile_id
  )
  select c.id, c.title, c.body,
    case when c.incident_id is not null then '/dashboard' else '/communications' end,
    coalesce((select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
              from public.push_subscriptions s where s.profile_id = c.recipient_profile_id), '[]'::jsonb)
  from claimed c;
$$;

create function public.push_record(p_id uuid, p_ok boolean, p_gone text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.push_subscriptions where endpoint = any (coalesce(p_gone, array[]::text[]));
  update public.push_subscriptions set last_ok_at = now()
    where p_ok and profile_id = (select recipient_profile_id from public.notifications where id = p_id)
      and not (endpoint = any (coalesce(p_gone, array[]::text[])));
  update public.notifications
    set push_status = case when p_ok then 'sent' when push_attempts >= 3 then 'failed' else 'pending' end,
        push_claimed_at = case when p_ok or push_attempts >= 3 then push_claimed_at end
    where id = p_id and push_status = 'pending';
end;
$$;

create function public.push_save_subscription(p_profile uuid, p_endpoint text, p_p256dh text, p_auth text) returns void
language sql security definer set search_path = '' as $$
  insert into public.push_subscriptions (profile_id, endpoint, p256dh, auth) values (p_profile, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set profile_id = excluded.profile_id, p256dh = excluded.p256dh, auth = excluded.auth,
    created_at = now();
$$;

create function public.push_remove_subscription(p_profile uuid, p_endpoint text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions where profile_id = p_profile and endpoint = p_endpoint;
$$;

-- SMS claim now also returns community contacts' numbers.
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
    set claimed_at = now(), attempts = m.attempts + 1
    from picked where m.id = picked.id
    returning m.id, m.profile_id, m.contact_id, m.body
  )
  select c.id, coalesce(p.phone_e164, ct.phone_e164), c.body
  from claimed c left join public.profiles p on p.id = c.profile_id
  left join public.community_contacts ct on ct.id = c.contact_id;
$$;

-- The dispatch tick also runs while push notifications wait.
create or replace function public._sms_dispatch_tick() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.sms_messages
             where direction = 'outbound' and status = 'queued' and not is_simulated and attempts < 3
               and created_at > now() - interval '24 hours')
     or exists (select 1 from public.notifications where push_status = 'pending' and push_attempts < 3
                and created_at > now() - interval '6 hours') then
    perform net.http_post(
      url := 'https://ifsl.vercel.app/api/sms/dispatch',
      body := '{}'::jsonb,
      headers := '{"Content-Type": "application/json"}'::jsonb,
      timeout_milliseconds := 10000);
  end if;
end;
$$;

-- 15. Grants ---------------------------------------------------------------------------------------------------------
revoke all on function public._render(text, jsonb, text), public._queue_sms(uuid, uuid, uuid, uuid, uuid, text, text, text),
  public._notify(text, uuid, text, uuid, uuid, jsonb, text[], uuid, text, uuid, uuid, text, text),
  public._incident_data(uuid), public._notify_service_restored(uuid),
  public._report_problem(uuid, text, uuid, text, text, public.action_channel),
  public._handle_reply(uuid, uuid, uuid, uuid, text, public.action_channel, boolean)
  from public, anon, authenticated;
revoke all on function public.push_claim(integer), public.push_record(uuid, boolean, text[]),
  public.push_save_subscription(uuid, text, text, text), public.push_remove_subscription(uuid, text)
  from public, anon, authenticated;
grant execute on function public.push_claim(integer), public.push_record(uuid, boolean, text[]),
  public.push_save_subscription(uuid, text, text, text), public.push_remove_subscription(uuid, text) to service_role;
grant execute on function public.notification_mark_read(uuid[]), public.notification_acknowledge(uuid),
  public.notification_reply(uuid, text), public.comms_audience_counts(uuid), public.comms_reply(uuid, text),
  public.comms_send_announcement(uuid, text[], text, text, text, text), public.comms_retry(uuid),
  public.comms_template_save(text, text, text, text, text),
  public.comms_contact_save(uuid, uuid, text, text, text, text), public.comms_contact_opt_out(uuid) to authenticated;
