-- Security hardening from the 14 Dec 2026 platform audit (additive; no data is deleted or changed).
--
-- 1. SMS identity: the phone number used to identify SMS senders is no longer taken from sign-up metadata, which
--    anyone calling the sign-up API can set. Phone and demo flag now come only from app metadata (server-only) or
--    are set later by an administrator.
-- 2. On-screen SMS replies (demonstration) act only when the incident they reply to is on a simulated site.
-- 3. Device rate limit counts every authenticated call (including duplicates and rejected batches), not only
--    stored rows, so a faulty or abused unit cannot flood the database or the audit log.
-- 4. Recording a manual recovery locks the incident row, like the other lifecycle steps.
-- 5. The audit log is append-only: updates are refused; deletes only inside an explicit retention run.
-- 6. New functions are no longer executable by signed-in users by default; each migration grants explicitly.

-- 1 ---------------------------------------------------------------------------------------------------------------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name, phone_e164, locale, is_demo)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1), 'User'),
    -- Trusted fields come from app metadata only (cannot be set by the person signing up).
    nullif(new.raw_app_meta_data ->> 'phone_e164', ''),
    case when new.raw_user_meta_data ->> 'locale' = 'sw' then 'sw' else 'en' end,
    coalesce((new.raw_app_meta_data ->> 'is_demo')::boolean, false)
  );
  return new;
end;
$$;

-- 2 ---------------------------------------------------------------------------------------------------------------
create or replace function public.sms_simulate_reply(p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_phone text;
  v_site uuid;
begin
  select phone_e164 into v_phone from public.profiles where id = (select auth.uid());
  if v_phone is null then return jsonb_build_object('ok', false, 'error', 'no_phone_on_profile'); end if;
  -- The reply acts on the latest incident SMS this person received (same context as a real SMS reply).
  select i.site_id into v_site from public.sms_messages m join public.incidents i on i.id = m.incident_id
    where m.profile_id = (select auth.uid()) and m.direction = 'outbound'
    order by m.created_at desc limit 1;
  if v_site is null then return jsonb_build_object('ok', false, 'error', 'no_incident_context'); end if;
  if not exists (select 1 from public.sites s join public.site_members sm on sm.site_id = s.id
                 where s.id = v_site and s.is_simulated and sm.user_id = (select auth.uid())) then
    return jsonb_build_object('ok', false, 'error', 'simulation_only_on_simulated_sites');
  end if;
  return public._handle_inbound_sms(v_phone, p_body, true);
end;
$$;

-- 3 ---------------------------------------------------------------------------------------------------------------
alter table public.devices
  add column rate_window_started_at timestamptz,
  add column rate_window_count integer not null default 0;
-- Not granted to authenticated: the existing column-level grant on devices stays unchanged.

create or replace function public.ingest_readings(p_device_key text, p_seq bigint, p_measured_at timestamptz,
  p_readings jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_device uuid;
  v_count integer;
begin
  if p_device_key is null or length(p_device_key) < 32 or p_seq is null or p_seq < 1 then
    return jsonb_build_object('ok', false, 'error', 'device_not_authorised');
  end if;
  select id into v_device from public.devices
    where key_hash = encode(extensions.digest(p_device_key, 'sha256'), 'hex') and revoked_at is null;
  if v_device is null then
    return jsonb_build_object('ok', false, 'error', 'device_not_authorised');
  end if;
  -- Rate limit per device: at most 30 calls per one-minute window, counting every call.
  update public.devices set
    rate_window_count = case when rate_window_started_at is null or rate_window_started_at <= now() - interval '1 minute'
                             then 1 else rate_window_count + 1 end,
    rate_window_started_at = case when rate_window_started_at is null or rate_window_started_at <= now() - interval '1 minute'
                                  then now() else rate_window_started_at end
    where id = v_device
    returning rate_window_count into v_count;
  if v_count > 30 then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;
  return public._ingest(v_device, p_seq, p_measured_at, p_readings, 'field');
end;
$$;

-- 4 ---------------------------------------------------------------------------------------------------------------
create or replace function public.incident_verify_recovery(p_incident uuid, p_note text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_inc public.incidents;
  v_role public.member_role;
begin
  select * into v_inc from public.incidents where id = p_incident for update;
  if v_inc.id is null then return 'not_found'; end if;
  v_role := public.site_role(v_inc.site_id);
  if v_role is null or v_role not in ('technician', 'admin') then return 'not_authorised'; end if;
  if v_inc.status not in ('open', 'acknowledged', 'assigned') then return 'already_' || v_inc.status; end if;
  if coalesce(trim(p_note), '') = '' then return 'note_required'; end if;
  perform public._mark_recovered(p_incident, 'manual', (select auth.uid()), 'web', left(p_note, 500));
  return 'ok';
end;
$$;

-- 5 ---------------------------------------------------------------------------------------------------------------
create function public._audit_log_append_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and current_setting('aquasentinel.retention_run', true) = 'on' then
    return old;
  end if;
  -- Allowed: anonymising the actor when a person's account is removed (foreign key "on delete set null"),
  -- so data-protection deletion requests keep working. Nothing else may change.
  if tg_op = 'UPDATE' and new.actor_id is null and old.actor_id is not null
     and (new.id, new.occurred_at, new.channel, new.site_id, new.entity, new.entity_id, new.action, new.details)
         is not distinct from
         (old.id, old.occurred_at, old.channel, old.site_id, old.entity, old.entity_id, old.action, old.details) then
    return new;
  end if;
  raise exception 'audit_log is append-only (% refused)', tg_op using errcode = '42501';
end;
$$;
revoke all on function public._audit_log_append_only() from public, anon, authenticated;
create trigger audit_log_append_only before update or delete on public.audit_log
  for each row execute function public._audit_log_append_only();

-- 6 ---------------------------------------------------------------------------------------------------------------
-- New functions are not callable through the API until a migration grants them explicitly. Both the schema-level
-- grant to authenticated and Postgres' built-in grant to PUBLIC (which anon and authenticated inherit) are removed.
alter default privileges in schema public revoke execute on functions from authenticated;
alter default privileges revoke execute on functions from public;
