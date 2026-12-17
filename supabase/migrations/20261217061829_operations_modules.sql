-- Operations modules (owner's brief 18 Dec 2026: Water systems, Infrastructure, Maintenance). Expand-only.
--
-- 1. maintenance_tasks: planned and routine work on an asset (inspection, service, cleaning, repair), assigned to a
--    technician, optionally linked to an incident. No existing table holds planned work: `incidents` are detected
--    faults and `maintenance_history` is a view of closed incidents. RLS like incidents; writes through functions.
-- 2. maintenance_save / maintenance_set_status: managers (Super administrator, water company or committee
--    administrators, site administrator, operator, committee member) plan and assign; the assigned technician starts
--    and completes. Assignment notifies the technician through the one engine (_notify 'maintenance_assigned').
-- 3. asset_save: managers add or edit an asset (name, kind, point, condition note); recent code; audited.
--    Coordinates entered here are recorded with is_surveyed = true only when the person says they were measured.
-- 4. Realtime: maintenance_tasks.

create table public.maintenance_tasks (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites (id) on delete cascade,
  asset_id uuid references public.assets (id) on delete set null,
  incident_id uuid references public.incidents (id) on delete set null,
  title text not null check (char_length(title) between 3 and 120),
  kind text not null check (kind in ('inspection', 'service', 'cleaning', 'repair')),
  due_on date not null,
  status text not null default 'planned' check (status in ('planned', 'scheduled', 'in_progress', 'done', 'cancelled')),
  assigned_to uuid references public.profiles (id) on delete set null,
  notes text check (notes is null or char_length(notes) <= 500),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  is_simulated boolean not null default false
);
create index maintenance_tasks_site_due on public.maintenance_tasks (site_id, due_on);
alter table public.maintenance_tasks enable row level security;
create policy "Read maintenance of visible water systems" on public.maintenance_tasks for select to authenticated
  using (public.site_access(site_id) is not null);
comment on table public.maintenance_tasks is 'Planned and routine maintenance on assets; faults stay in incidents.';

-- Who may plan work and edit infrastructure on a water system (never county oversight, never a technician alone).
create function public._can_manage_site(p_site uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.site_access(p_site) in ('platform', 'company', 'committee', 'admin', 'operator'), false);
$$;

create function public.maintenance_save(p_id uuid, p_site uuid, p_asset uuid, p_title text, p_kind text, p_due date,
  p_assignee uuid, p_notes text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.maintenance_tasks;
  v_prev uuid;
  v_asset text;
begin
  if not public._can_manage_site(p_site) then return jsonb_build_object('result', 'not_authorised'); end if;
  if p_title is null or char_length(btrim(p_title)) < 3 then return jsonb_build_object('result', 'title_required'); end if;
  if p_kind not in ('inspection', 'service', 'cleaning', 'repair') then return jsonb_build_object('result', 'invalid_kind'); end if;
  if p_due is null then return jsonb_build_object('result', 'due_required'); end if;
  if p_asset is not null and not exists (select 1 from public.assets where id = p_asset and site_id = p_site) then
    return jsonb_build_object('result', 'invalid_asset'); end if;
  if p_assignee is not null and not exists (select 1 from public.site_members m join public.profiles p on p.id = m.user_id
      where m.site_id = p_site and m.user_id = p_assignee and m.role = 'technician' and p.account_status = 'active') then
    return jsonb_build_object('result', 'invalid_assignee'); end if;
  if p_id is null then
    insert into public.maintenance_tasks (site_id, asset_id, title, kind, due_on, status, assigned_to, notes, created_by, is_simulated)
    values (p_site, p_asset, btrim(p_title), p_kind, p_due, case when p_assignee is null then 'planned' else 'scheduled' end,
      p_assignee, nullif(btrim(coalesce(p_notes, '')), ''), v_uid, (select is_simulated from public.sites where id = p_site))
    returning * into v_row;
  else
    select assigned_to into v_prev from public.maintenance_tasks where id = p_id and site_id = p_site for update;
    if not found then return jsonb_build_object('result', 'not_found'); end if;
    update public.maintenance_tasks set asset_id = p_asset, title = btrim(p_title), kind = p_kind, due_on = p_due,
      assigned_to = p_assignee, notes = nullif(btrim(coalesce(p_notes, '')), ''),
      status = case when status in ('planned', 'scheduled') then case when p_assignee is null then 'planned' else 'scheduled' end else status end
    where id = p_id returning * into v_row;
  end if;
  perform public._audit(v_uid, 'web', p_site, 'maintenance_task', v_row.id, case when p_id is null then 'maintenance_planned' else 'maintenance_updated' end,
    jsonb_build_object('title', v_row.title, 'kind', v_row.kind, 'due_on', v_row.due_on, 'assigned_to', v_row.assigned_to));
  if v_row.assigned_to is not null and v_row.assigned_to is distinct from v_prev then
    select coalesce(details ->> 'map_label', name) into v_asset from public.assets where id = v_row.asset_id;
    perform public._notify('maintenance_assigned', p_site, 'maintenance_task', v_row.id, null,
      jsonb_build_object('task', v_row.title, 'asset', coalesce(v_asset, ''), 'due', to_char(v_row.due_on, 'DD Mon YYYY'),
        'site', (select name from public.sites where id = p_site), 'technician_id', v_row.assigned_to, 'dedupe', v_row.assigned_to),
      array['technician'], v_uid, 'info', v_row.assigned_to);
  end if;
  return jsonb_build_object('result', 'ok', 'id', v_row.id);
end;
$$;

create function public.maintenance_set_status(p_id uuid, p_status text, p_note text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.maintenance_tasks;
begin
  select * into v_row from public.maintenance_tasks where id = p_id for update;
  if not found or public.site_access(v_row.site_id) is null then return 'not_found'; end if;
  if not (public._can_manage_site(v_row.site_id) or (v_row.assigned_to = v_uid and public.site_role(v_row.site_id) = 'technician')) then
    return 'not_authorised'; end if;
  if p_status not in ('in_progress', 'done', 'cancelled') then return 'invalid_status'; end if;
  if p_status = 'cancelled' and not public._can_manage_site(v_row.site_id) then return 'not_authorised'; end if;
  if v_row.status in ('done', 'cancelled') then return 'already_finished'; end if;
  update public.maintenance_tasks set status = p_status,
    started_at = case when p_status = 'in_progress' then now() else coalesce(started_at, case when p_status = 'done' then now() end) end,
    completed_at = case when p_status = 'done' then now() end,
    notes = coalesce(nullif(btrim(coalesce(p_note, '')), ''), notes)
  where id = p_id;
  perform public._audit(v_uid, 'web', v_row.site_id, 'maintenance_task', p_id,
    case p_status when 'in_progress' then 'maintenance_started' when 'done' then 'maintenance_completed' else 'maintenance_cancelled' end,
    jsonb_build_object('title', v_row.title, 'note', nullif(btrim(coalesce(p_note, '')), '')));
  return 'ok';
end;
$$;

create function public.asset_save(p_id uuid, p_site uuid, p_kind public.asset_kind, p_name text, p_latitude double precision,
  p_longitude double precision, p_surveyed boolean, p_condition text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
begin
  if not public._can_manage_site(p_site) then return jsonb_build_object('result', 'not_authorised'); end if;
  if not public._recent_otp_sign_in() then return jsonb_build_object('result', 'reauth_required'); end if;
  if p_name is null or char_length(btrim(p_name)) not between 3 and 80 then return jsonb_build_object('result', 'name_required'); end if;
  if (p_latitude is null) <> (p_longitude is null) or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then
    return jsonb_build_object('result', 'invalid_location'); end if;
  if p_condition is not null and p_condition not in ('good', 'fair', 'poor') then return jsonb_build_object('result', 'invalid_condition'); end if;
  if p_id is null then
    insert into public.assets (site_id, kind, name, latitude, longitude, is_surveyed, details)
    values (p_site, p_kind, btrim(p_name), p_latitude, p_longitude, coalesce(p_surveyed, false) and p_latitude is not null,
      jsonb_strip_nulls(jsonb_build_object('condition', p_condition)))
    returning id into v_id;
  else
    update public.assets set kind = p_kind, name = btrim(p_name), latitude = p_latitude, longitude = p_longitude,
      is_surveyed = coalesce(p_surveyed, false) and p_latitude is not null,
      details = case when p_condition is null then details - 'condition' else details || jsonb_build_object('condition', p_condition) end
    where id = p_id and site_id = p_site returning id into v_id;
    if v_id is null then return jsonb_build_object('result', 'not_found'); end if;
  end if;
  perform public._audit(v_uid, 'web', p_site, 'asset', v_id, case when p_id is null then 'asset_added' else 'asset_updated' end,
    jsonb_build_object('name', btrim(p_name), 'kind', p_kind, 'latitude', p_latitude, 'longitude', p_longitude, 'surveyed', p_surveyed, 'condition', p_condition));
  return jsonb_build_object('result', 'ok', 'id', v_id);
end;
$$;

revoke all on function public._can_manage_site(uuid) from public, anon;
revoke all on function public.maintenance_save(uuid, uuid, uuid, text, text, date, uuid, text) from public, anon;
revoke all on function public.maintenance_set_status(uuid, text, text) from public, anon;
revoke all on function public.asset_save(uuid, uuid, public.asset_kind, text, double precision, double precision, boolean, text) from public, anon;
grant execute on function public._can_manage_site(uuid) to authenticated;
grant execute on function public.maintenance_save(uuid, uuid, uuid, text, text, date, uuid, text) to authenticated;
grant execute on function public.maintenance_set_status(uuid, text, text) to authenticated;
grant execute on function public.asset_save(uuid, uuid, public.asset_kind, text, double precision, double precision, boolean, text) to authenticated;
grant select on public.maintenance_tasks to authenticated;

-- The maintenance board for the water systems the caller may see: planned work plus incident repairs, with technician
-- names (never for county oversight, which sees no personal data), and the technicians a manager may assign.
create function public.maintenance_board(p_sites uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  with visible as (
    select id, public.site_access(id) as access from public.sites
    where id = any (p_sites) and public.site_access(id) is not null)
  select jsonb_build_object(
    'tasks', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'site_id', t.site_id, 'site', s.name, 'asset_id', t.asset_id,
        'asset', coalesce(a.details ->> 'map_label', a.name), 'title', t.title, 'kind', t.kind, 'due_on', t.due_on,
        'status', t.status, 'assigned_to', t.assigned_to,
        'technician', case when v.access <> 'county' then p.full_name end,
        'notes', case when v.access <> 'county' then t.notes end,
        'incident_id', t.incident_id, 'started_at', t.started_at, 'completed_at', t.completed_at) order by t.due_on, t.created_at)
      from public.maintenance_tasks t join visible v on v.id = t.site_id join public.sites s on s.id = t.site_id
      left join public.assets a on a.id = t.asset_id left join public.profiles p on p.id = t.assigned_to), '[]'),
    'repairs', coalesce((select jsonb_agg(jsonb_build_object(
        'id', i.id, 'reference', i.reference, 'site_id', i.site_id, 'site', s.name, 'title', i.title, 'status', i.status,
        'detected_at', i.detected_at, 'closed_at', i.closed_at, 'action_taken', case when v.access <> 'county' then i.action_taken end,
        'repair_cost_kes', i.repair_cost_kes, 'technician', case when v.access <> 'county' then p.full_name end) order by i.detected_at desc)
      from public.incidents i join visible v on v.id = i.site_id join public.sites s on s.id = i.site_id
      left join public.profiles p on p.id = i.assigned_to
      where i.status in ('acknowledged', 'assigned', 'recovered') or (i.status = 'closed' and i.action_taken is not null and i.closed_at > now() - interval '90 days')), '[]'),
    'technicians', coalesce((select jsonb_agg(jsonb_build_object('site_id', m.site_id, 'user_id', m.user_id, 'full_name', p.full_name) order by p.full_name)
      from public.site_members m join public.profiles p on p.id = m.user_id join visible v on v.id = m.site_id
      where m.role = 'technician' and p.account_status = 'active' and public._can_manage_site(m.site_id)), '[]'));
$$;
revoke all on function public.maintenance_board(uuid[]) from public, anon;
grant execute on function public.maintenance_board(uuid[]) to authenticated;

insert into public.notification_templates (event_type, audience, locale, title, body, channels, description) values
  ('maintenance_assigned', 'technician', 'en', 'Maintenance job: {task}',
   E'AquaSentinel maintenance\nSite: {site}\nJob: {task} {asset}\nDue: {due}\nOpen Maintenance to start it.',
   array['inapp', 'sms', 'push'], 'A technician is assigned a planned maintenance job.'),
  ('maintenance_assigned', 'technician', 'sw', 'Kazi ya matengenezo: {task}',
   E'AquaSentinel matengenezo\nEneo: {site}\nKazi: {task} {asset}\nTarehe: {due}\nFungua Matengenezo kuianza.',
   array['inapp', 'sms', 'push'], 'A technician is assigned a planned maintenance job.')
on conflict (event_type, audience, locale) do nothing;

alter publication supabase_realtime add table public.maintenance_tasks;

-- Demonstration: a realistic schedule on simulated sites only.
insert into public.maintenance_tasks (site_id, asset_id, title, kind, due_on, status, assigned_to, notes, is_simulated)
select s.id, a.id, t.title, t.mkind, current_date + t.days, case when tech.user_id is null or t.days > 7 then 'planned' else 'scheduled' end,
  case when t.days <= 7 then tech.user_id end, t.notes, true
from public.sites s
cross join (values
  ('pipeline', 'Pipeline inspection', 'inspection', 1, 'Walk the main line and check joints between the pressure sensors.'),
  ('intake_pump', 'Pump service', 'service', 3, 'Check bearings, seals and the intake screen.'),
  ('solar_power', 'Solar panel cleaning', 'cleaning', 4, 'Clean the panels and check the battery terminals.'),
  ('storage_tank', 'Tank inspection', 'inspection', 11, 'Inspect the tank walls and the outlet valve.')
) as t(kind, title, mkind, days, notes)
join public.assets a on a.site_id = s.id and a.kind::text = t.kind
left join lateral (select m.user_id from public.site_members m where m.site_id = s.id and m.role = 'technician' order by m.created_at limit 1) tech on true
where s.is_simulated and not exists (select 1 from public.maintenance_tasks x where x.site_id = s.id);
