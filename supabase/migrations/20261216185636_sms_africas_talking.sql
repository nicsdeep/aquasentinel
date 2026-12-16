-- Alert SMS through Africa's Talking (owner decision, 16 Dec 2026). Expand-only: new columns and functions, no data change.
--
-- _send_sms() already queues alerts for real (non-simulated) sites as 'queued'. Until now nothing sent them.
-- The server route /api/sms/dispatch now claims queued rows, hands them to Africa's Talking and records the result;
-- Africa's Talking's delivery report (/api/sms/delivery) is the only way a message becomes 'delivered'.
-- Simulated (demo) sites are unchanged: recorded as 'sent', never texted.

create extension if not exists pg_net with schema extensions;

alter table public.sms_messages
  add column provider_message_id text,
  add column claimed_at timestamptz,
  add column attempts smallint not null default 0;

create unique index sms_provider_message_id on public.sms_messages (provider_message_id)
  where provider_message_id is not null;
create index sms_outbound_queue on public.sms_messages (created_at)
  where status = 'queued' and direction = 'outbound' and not is_simulated;

comment on column public.sms_messages.provider_message_id is 'Africa''s Talking message id, set when the provider accepts the message.';

-- Claim up to p_limit queued alerts for sending. A claim expires after 2 minutes (a crashed send is retried);
-- after 3 attempts the message is failed by sms_record_send; alerts older than 24 hours are never sent. Returns the current verified number of the recipient.
create function public.sms_claim_outbound(p_limit integer default 20)
returns table (id uuid, phone text, body text)
language sql security definer set search_path = '' as $$
  with picked as (
    select m.id from public.sms_messages m
    where m.direction = 'outbound' and m.status = 'queued' and not m.is_simulated
      and m.attempts < 3
      and m.created_at > now() - interval '24 hours'  -- stale alerts (e.g. queued before SMS was connected) are never sent
      and (m.claimed_at is null or m.claimed_at < now() - interval '2 minutes')
    order by m.created_at
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
    for update of m skip locked
  ), claimed as (
    update public.sms_messages m
    set claimed_at = now(), attempts = m.attempts + 1
    from picked where m.id = picked.id
    returning m.id, m.profile_id, m.body
  )
  select c.id, p.phone_e164, c.body
  from claimed c left join public.profiles p on p.id = c.profile_id;
$$;

-- Record the outcome of handing one claimed message to Africa's Talking.
create function public.sms_record_send(p_id uuid, p_ok boolean, p_provider_id text, p_error text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.sms_messages;
begin
  select * into v from public.sms_messages where id = p_id and status = 'queued' for update;
  if not found then return; end if;
  if p_ok then
    update public.sms_messages
    set status = 'sent', provider_message_id = nullif(p_provider_id, ''), error = null, claimed_at = null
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

-- Africa's Talking delivery report. Only a 'sent' message with a matching provider id changes;
-- 'Success' is the provider's confirmation of delivery, the only way to reach 'delivered'.
create function public.sms_delivery_report(p_provider_id text, p_status text)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v public.sms_messages;
  v_new public.sms_status;
begin
  v_new := case p_status
    when 'Success' then 'delivered'::public.sms_status
    when 'Failed' then 'failed'::public.sms_status
    when 'Rejected' then 'failed'::public.sms_status
    else null end;
  if v_new is null or coalesce(p_provider_id, '') = '' then return false; end if;
  select * into v from public.sms_messages
  where provider_message_id = p_provider_id and status = 'sent' for update;
  if not found then return false; end if;
  update public.sms_messages
  set status = v_new,
      delivered_at = case when v_new = 'delivered' then now() end,
      error = case when v_new = 'failed' then left('Provider reported: ' || p_status, 200) end
  where id = v.id;
  perform public._audit(null, 'system', v.site_id, 'sms_messages', v.id, 'sms_delivery_report',
    jsonb_build_object('status', p_status, 'provider', 'africas_talking'));
  return true;
end;
$$;

-- Only the server (service role) may claim, record or confirm messages.
revoke all on function public.sms_claim_outbound(integer) from public, anon, authenticated;
revoke all on function public.sms_record_send(uuid, boolean, text, text) from public, anon, authenticated;
revoke all on function public.sms_delivery_report(text, text) from public, anon, authenticated;
grant execute on function public.sms_claim_outbound(integer) to service_role;
grant execute on function public.sms_record_send(uuid, boolean, text, text) to service_role;
grant execute on function public.sms_delivery_report(text, text) to service_role;

-- Every minute, and only when alerts are waiting, ask the app to send them. The request carries no data and no
-- secret: the route only sends what the database already queued, each message once.
create function public._sms_dispatch_tick() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.sms_messages
             where direction = 'outbound' and status = 'queued' and not is_simulated and attempts < 3
               and created_at > now() - interval '24 hours') then
    perform net.http_post(
      url := 'https://ifsl.vercel.app/api/sms/dispatch',
      body := '{}'::jsonb,
      headers := '{"Content-Type": "application/json"}'::jsonb,
      timeout_milliseconds := 10000);
  end if;
end;
$$;
revoke all on function public._sms_dispatch_tick() from public, anon, authenticated;

select cron.schedule('aquasentinel-sms-dispatch', '* * * * *', $cron$select public._sms_dispatch_tick()$cron$);
