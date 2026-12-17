-- Metering, customers, billing and payments (owner's brief 18 Dec 2026; owner's choices: flat KSh 100 per m³ tariff,
-- editable; simulated M-Pesa confirmation with receipts, never shown as real settlement). Expand-only.
--
-- New tables, each justified because no existing table can hold it: customers (people and water points served; profiles
-- need a sign-in account and community_contacts only hold SMS consent), meters, meter_readings (readings are per
-- monitoring device and metric, not per customer meter), tariffs, bills and payments.
-- Access: water-service providers only (Super administrator, water company and committee administrators, site
-- administrator, operator, committee member: `_can_manage_site`). County oversight and technicians never read customer,
-- billing or payment records. Writes through functions; every change audited; bills and receipts notify the customer by
-- SMS through the one engine (`_notify`, community audience, one contact), so ordinary phones without internet are told.
-- Payments: `mpesa_simulated` exists only on simulated (demonstration) sites and is confirmed by a labelled simulated
-- provider; real sites can record cash only until a real provider is approved and configured.

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites (id) on delete cascade,
  account_no text not null,
  full_name text not null check (char_length(full_name) between 2 and 80),
  phone_e164 text check (phone_e164 is null or phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  kind text not null default 'household' check (kind in ('household', 'farm', 'water_point', 'institution')),
  zone text not null check (char_length(zone) between 2 and 60),
  status text not null default 'active' check (status in ('active', 'disconnected')),
  contact_id uuid references public.community_contacts (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  is_simulated boolean not null default false,
  unique (site_id, account_no)
);

create table public.meters (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites (id) on delete cascade,
  customer_id uuid references public.customers (id) on delete set null,
  serial text not null unique check (char_length(serial) between 3 and 40),
  installed_on date not null default current_date,
  status text not null default 'active' check (status in ('active', 'faulty', 'removed')),
  is_simulated boolean not null default false
);

create table public.meter_readings (
  id bigint generated always as identity primary key,
  meter_id uuid not null references public.meters (id) on delete cascade,
  site_id uuid not null references public.sites (id) on delete cascade,
  reading_m3 numeric(12, 3) not null check (reading_m3 >= 0),
  read_at timestamptz not null default now(),
  source text not null check (source in ('simulated', 'manual', 'device')),
  recorded_by uuid references public.profiles (id) on delete set null
);
create index meter_readings_meter_time on public.meter_readings (meter_id, read_at desc);
create index meter_readings_site_time on public.meter_readings (site_id, read_at desc);

create table public.tariffs (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites (id) on delete cascade,
  price_per_m3 numeric(10, 2) not null check (price_per_m3 > 0 and price_per_m3 <= 10000),
  fixed_charge numeric(10, 2) not null default 0 check (fixed_charge >= 0 and fixed_charge <= 100000),
  effective_from timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null
);
create index tariffs_site_from on public.tariffs (site_id, effective_from desc);

create table public.bills (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  meter_id uuid references public.meters (id) on delete set null,
  number text not null unique,
  period_start date not null,
  period_end date not null,
  opening_m3 numeric(12, 3) not null,
  closing_m3 numeric(12, 3) not null,
  usage_m3 numeric(12, 3) not null check (usage_m3 >= 0),
  price_per_m3 numeric(10, 2) not null,
  fixed_charge numeric(10, 2) not null,
  amount_kes numeric(12, 2) not null check (amount_kes >= 0),
  paid_kes numeric(12, 2) not null default 0,
  status text not null default 'issued' check (status in ('issued', 'part_paid', 'paid')),
  issued_at timestamptz not null default now(),
  due_on date not null,
  is_simulated boolean not null default false,
  unique (customer_id, period_start)
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites (id) on delete cascade,
  bill_id uuid not null references public.bills (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  amount_kes numeric(12, 2) not null check (amount_kes > 0),
  method text not null check (method in ('mpesa_simulated', 'cash')),
  phone_masked text,
  provider_reference text,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'failed')),
  receipt_no text unique,
  requested_at timestamptz not null default now(),
  confirmed_at timestamptz,
  recorded_by uuid references public.profiles (id) on delete set null,
  is_simulated boolean not null default false
);
create index payments_bill on public.payments (bill_id);

alter table public.customers enable row level security;
alter table public.meters enable row level security;
alter table public.meter_readings enable row level security;
alter table public.tariffs enable row level security;
alter table public.bills enable row level security;
alter table public.payments enable row level security;
create policy "Providers read customers" on public.customers for select to authenticated using (public._can_manage_site(site_id));
create policy "Providers read meters" on public.meters for select to authenticated using (public._can_manage_site(site_id));
create policy "Providers read meter readings" on public.meter_readings for select to authenticated using (public._can_manage_site(site_id));
create policy "Providers read tariffs" on public.tariffs for select to authenticated using (public._can_manage_site(site_id));
create policy "Providers read bills" on public.bills for select to authenticated using (public._can_manage_site(site_id));
create policy "Providers read payments" on public.payments for select to authenticated using (public._can_manage_site(site_id));
grant select on public.customers, public.meters, public.meter_readings, public.tariffs, public.bills, public.payments to authenticated;

-- Meter status: latest reading, today's use, 7-day daily average and "Higher" when today's use is over twice it.
create view public.meter_status with (security_invoker = true) as
  select m.id as meter_id, m.site_id, m.serial, m.status as meter_status, m.customer_id, c.full_name as customer, c.account_no,
    c.zone, c.kind, l.reading_m3 as latest_m3, l.read_at as latest_at,
    round(coalesce(l.reading_m3 - d.reading_m3, 0), 3) as today_m3,
    round(coalesce((l.reading_m3 - w.reading_m3) / 7.0, 0), 3) as avg_daily_m3,
    case when l.read_at is null or l.read_at < now() - interval '1 day' then 'no_data'
         when w.reading_m3 is not null and (l.reading_m3 - w.reading_m3) > 0
              and (l.reading_m3 - coalesce(d.reading_m3, l.reading_m3)) > 2 * (l.reading_m3 - w.reading_m3) / 7.0 then 'higher'
         else 'normal' end as usage_status
  from public.meters m
  left join public.customers c on c.id = m.customer_id
  left join lateral (select reading_m3, read_at from public.meter_readings r where r.meter_id = m.id order by read_at desc limit 1) l on true
  left join lateral (select reading_m3 from public.meter_readings r where r.meter_id = m.id
                     and r.read_at <= date_trunc('day', now() at time zone 'Africa/Nairobi') at time zone 'Africa/Nairobi'
                     order by read_at desc limit 1) d on true
  left join lateral (select reading_m3 from public.meter_readings r where r.meter_id = m.id
                     and r.read_at <= now() - interval '7 days' order by read_at desc limit 1) w on true;
grant select on public.meter_status to authenticated;

-- Helpers ------------------------------------------------------------------------------------------------------------
create function public._current_tariff(p_site uuid) returns public.tariffs
language sql stable security definer set search_path = '' as $$
  select * from public.tariffs where site_id = p_site and effective_from <= now() order by effective_from desc limit 1;
$$;

create function public._meter_at(p_meter uuid, p_at timestamptz) returns numeric
language sql stable security definer set search_path = '' as $$
  select reading_m3 from public.meter_readings where meter_id = p_meter and read_at <= p_at order by read_at desc limit 1;
$$;

create function public._money(p numeric) returns text language sql immutable as $$
  select 'KSh ' || to_char(p, 'FM999,999,990.00');
$$;

-- Customers ----------------------------------------------------------------------------------------------------------
create function public.customer_save(p_id uuid, p_site uuid, p_name text, p_phone text, p_kind text, p_zone text,
  p_meter_serial text, p_sms_consent boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
  v_contact uuid;
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'), '');
  v_no text;
begin
  if not public._can_manage_site(p_site) then return jsonb_build_object('result', 'not_authorised'); end if;
  if not public._recent_otp_sign_in() then return jsonb_build_object('result', 'reauth_required'); end if;
  if p_name is null or char_length(btrim(p_name)) not between 2 and 80 then return jsonb_build_object('result', 'name_required'); end if;
  if v_phone is not null and v_phone ~ '^0[17][0-9]{8}$' then v_phone := '+254' || substr(v_phone, 2); end if;
  if v_phone is not null and v_phone !~ '^\+[1-9][0-9]{7,14}$' then return jsonb_build_object('result', 'invalid_phone'); end if;
  if p_kind not in ('household', 'farm', 'water_point', 'institution') then return jsonb_build_object('result', 'invalid_kind'); end if;
  if p_zone is null or char_length(btrim(p_zone)) not between 2 and 60 then return jsonb_build_object('result', 'zone_required'); end if;
  if v_phone is not null and coalesce(p_sms_consent, false) then
    insert into public.community_contacts (site_id, full_name, phone_e164, consent_source, added_by)
    values (p_site, btrim(p_name), v_phone, 'Customer registration (billing and service SMS)', v_uid)
    on conflict (site_id, phone_e164) do update set full_name = excluded.full_name, opted_out_at = null
    returning id into v_contact;
  end if;
  if p_id is not null and not coalesce(p_sms_consent, false) then
    -- consent withdrawn: the contact stops receiving messages (kept for history, never deleted)
    update public.community_contacts k set opted_out_at = now()
    from public.customers c where c.id = p_id and k.id = c.contact_id and k.opted_out_at is null;
  end if;
  if p_id is null then
    select 'NGM-' || lpad((count(*) + 1)::text, 4, '0') into v_no from public.customers where site_id = p_site;
    insert into public.customers (site_id, account_no, full_name, phone_e164, kind, zone, contact_id, created_by, is_simulated)
    values (p_site, v_no, btrim(p_name), v_phone, p_kind, btrim(p_zone), v_contact, v_uid, (select is_simulated from public.sites where id = p_site))
    returning id into v_id;
  else
    update public.customers set full_name = btrim(p_name), phone_e164 = v_phone, kind = p_kind, zone = btrim(p_zone),
      contact_id = coalesce(v_contact, case when coalesce(p_sms_consent, false) then contact_id end)
    where id = p_id and site_id = p_site returning id into v_id;
    if v_id is null then return jsonb_build_object('result', 'not_found'); end if;
  end if;
  if nullif(btrim(coalesce(p_meter_serial, '')), '') is not null then
    if exists (select 1 from public.meters where serial = btrim(p_meter_serial) and customer_id is distinct from v_id) then
      return jsonb_build_object('result', 'meter_taken'); end if;
    insert into public.meters (site_id, customer_id, serial, is_simulated)
    values (p_site, v_id, btrim(p_meter_serial), (select is_simulated from public.sites where id = p_site))
    on conflict (serial) do nothing;
  end if;
  perform public._audit(v_uid, 'web', p_site, 'customer', v_id, case when p_id is null then 'customer_added' else 'customer_updated' end,
    jsonb_build_object('kind', p_kind, 'zone', btrim(p_zone), 'sms_consent', coalesce(p_sms_consent, false)));
  return jsonb_build_object('result', 'ok', 'id', v_id);
end;
$$;

-- Readings -----------------------------------------------------------------------------------------------------------
create function public.meter_reading_add(p_meter uuid, p_reading numeric) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_site uuid;
  v_last numeric;
begin
  select site_id into v_site from public.meters where id = p_meter;
  if v_site is null or not public._can_manage_site(v_site) then return 'not_authorised'; end if;
  v_last := public._meter_at(p_meter, now());
  if p_reading is null or p_reading < coalesce(v_last, 0) then return 'reading_lower_than_last'; end if;
  insert into public.meter_readings (meter_id, site_id, reading_m3, source, recorded_by) values (p_meter, v_site, p_reading, 'manual', (select auth.uid()));
  perform public._audit((select auth.uid()), 'web', v_site, 'meter', p_meter, 'meter_read', jsonb_build_object('reading_m3', p_reading));
  return 'ok';
end;
$$;

-- Simulated smart meters on demonstration sites: a reading every 15 minutes with a daily pattern by customer type.
create function public._meters_tick() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_hour int := extract(hour from now() at time zone 'Africa/Nairobi');
  v_shape numeric := case when v_hour between 6 and 9 then 2.2 when v_hour between 17 and 20 then 1.8
                          when v_hour between 10 and 16 then 0.9 else 0.15 end;
begin
  insert into public.meter_readings (meter_id, site_id, reading_m3, read_at, source)
  select m.id, m.site_id,
    coalesce(public._meter_at(m.id, now()), 0)
      + round((case c.kind when 'farm' then 2.4 when 'water_point' then 4.8 when 'institution' then 1.6 else 0.38 end)
              * v_shape / 96.0 * (0.6 + (abs(hashtext(m.id::text || now()::text)) % 80) / 100.0), 3),
    now(), 'simulated'
  from public.meters m join public.customers c on c.id = m.customer_id
  where m.is_simulated and m.status = 'active';
end;
$$;

-- Bills --------------------------------------------------------------------------------------------------------------
create function public._bill_customer(p_customer uuid, p_start date, p_actor uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  c public.customers;
  m public.meters;
  t public.tariffs;
  v_end date := (p_start + interval '1 month')::date;
  v_tz text;
  v_open numeric;
  v_close numeric;
  v_id uuid;
  v_seq int;
begin
  select * into c from public.customers where id = p_customer and status = 'active';
  if c.id is null then return null; end if;
  select * into m from public.meters where customer_id = c.id and status <> 'removed' order by installed_on limit 1;
  if m.id is null then return null; end if;
  t := public._current_tariff(c.site_id);
  if t.id is null then return null; end if;
  select timezone into v_tz from public.sites where id = c.site_id;
  v_open := coalesce(public._meter_at(m.id, (p_start::timestamp at time zone v_tz)), 0);
  v_close := public._meter_at(m.id, (v_end::timestamp at time zone v_tz));
  if v_close is null then return null; end if;
  select count(*) + 1 into v_seq from public.bills where site_id = c.site_id and period_start = p_start;
  insert into public.bills (site_id, customer_id, meter_id, number, period_start, period_end, opening_m3, closing_m3, usage_m3,
    price_per_m3, fixed_charge, amount_kes, due_on, is_simulated)
  values (c.site_id, c.id, m.id, 'INV-' || to_char(p_start, 'YYYYMM') || '-' || lpad(v_seq::text, 4, '0'), p_start, v_end - 1,
    v_open, v_close, greatest(v_close - v_open, 0), t.price_per_m3, t.fixed_charge,
    round(greatest(v_close - v_open, 0) * t.price_per_m3 + t.fixed_charge, 0), v_end + 14, c.is_simulated)
  on conflict (customer_id, period_start) do nothing
  returning id into v_id;
  if v_id is not null and c.contact_id is not null then
    perform public._notify('bill_issued', c.site_id, 'bill', v_id, null,
      (select jsonb_build_object('name', split_part(c.full_name, ' ', 1), 'account', c.account_no, 'number', b.number,
         'usage', to_char(b.usage_m3, 'FM999990.0'), 'amount', public._money(b.amount_kes), 'due', to_char(b.due_on, 'DD Mon YYYY'),
         'month', to_char(p_start, 'Mon YYYY'), 'dedupe', b.number) from public.bills b where b.id = v_id),
      array['community'], p_actor, 'info', null, c.contact_id);
  end if;
  return v_id;
end;
$$;

create function public.bills_generate(p_site uuid, p_month date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_start date := date_trunc('month', p_month)::date;
  v_count int := 0;
  r record;
begin
  if not public._can_manage_site(p_site) then return jsonb_build_object('result', 'not_authorised'); end if;
  if v_start >= date_trunc('month', now() at time zone 'Africa/Nairobi')::date then return jsonb_build_object('result', 'month_not_finished'); end if;
  if public._current_tariff(p_site) is null then return jsonb_build_object('result', 'no_tariff'); end if;
  for r in select id from public.customers where site_id = p_site and status = 'active' order by account_no loop
    if public._bill_customer(r.id, v_start, (select auth.uid())) is not null then v_count := v_count + 1; end if;
  end loop;
  perform public._audit((select auth.uid()), 'web', p_site, 'billing', p_site, 'bills_generated',
    jsonb_build_object('month', to_char(v_start, 'YYYY-MM'), 'bills', v_count));
  return jsonb_build_object('result', 'ok', 'bills', v_count);
end;
$$;

-- Automatic monthly billing: on the 1st, every site with a tariff gets last month's bills (idempotent).
create function public._bills_monthly_tick() returns void
language plpgsql security definer set search_path = '' as $$
declare
  s record;
  c record;
  v_start date := (date_trunc('month', now() at time zone 'Africa/Nairobi') - interval '1 month')::date;
begin
  for s in select distinct site_id from public.tariffs loop
    for c in select id from public.customers where site_id = s.site_id and status = 'active' loop
      perform public._bill_customer(c.id, v_start, null);
    end loop;
  end loop;
end;
$$;

create function public.tariff_set(p_site uuid, p_price numeric, p_fixed numeric) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not public._can_manage_site(p_site) then return 'not_authorised'; end if;
  if not public._recent_otp_sign_in() then return 'reauth_required'; end if;
  if p_price is null or p_price <= 0 or p_price > 10000 or coalesce(p_fixed, 0) < 0 or coalesce(p_fixed, 0) > 100000 then return 'invalid_tariff'; end if;
  insert into public.tariffs (site_id, price_per_m3, fixed_charge, created_by) values (p_site, p_price, coalesce(p_fixed, 0), (select auth.uid()));
  perform public._audit((select auth.uid()), 'web', p_site, 'tariff', p_site, 'tariff_set',
    jsonb_build_object('price_per_m3', p_price, 'fixed_charge', coalesce(p_fixed, 0)));
  return 'ok';
end;
$$;

-- Payments -----------------------------------------------------------------------------------------------------------
create function public._payment_confirm(p_payment uuid, p_reference text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p public.payments;
  b public.bills;
  c public.customers;
  v_receipt text;
begin
  select * into p from public.payments where id = p_payment for update;
  if p.id is null or p.status <> 'pending' then return; end if;
  v_receipt := 'RCT-' || to_char(now() at time zone 'Africa/Nairobi', 'YYMMDD') || '-' || upper(substr(replace(p.id::text, '-', ''), 1, 6));
  update public.payments set status = 'confirmed', confirmed_at = now(), receipt_no = v_receipt,
    provider_reference = coalesce(p_reference, provider_reference) where id = p.id;
  update public.bills set paid_kes = paid_kes + p.amount_kes,
    status = case when paid_kes + p.amount_kes >= amount_kes then 'paid' else 'part_paid' end
  where id = p.bill_id returning * into b;
  select * into c from public.customers where id = p.customer_id;
  perform public._audit(p.recorded_by, 'system', p.site_id, 'payment', p.id, 'payment_confirmed',
    jsonb_build_object('bill', b.number, 'amount_kes', p.amount_kes, 'method', p.method, 'receipt', v_receipt,
      'simulated', p.method = 'mpesa_simulated'));
  if c.contact_id is not null then
    perform public._notify('payment_received', p.site_id, 'payment', p.id, null,
      jsonb_build_object('name', split_part(c.full_name, ' ', 1), 'amount', public._money(p.amount_kes), 'number', b.number,
        'receipt', v_receipt, 'balance', public._money(greatest(b.amount_kes - b.paid_kes, 0)), 'dedupe', v_receipt),
      array['community'], null, 'info', null, c.contact_id);
  end if;
end;
$$;

-- Ask for an M-Pesa payment. Only demonstration sites have a (simulated) provider; real sites record cash until a real
-- provider is approved and configured.
create function public.payment_request(p_bill uuid, p_phone text, p_amount numeric) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b public.bills;
  v_id uuid;
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
begin
  select * into b from public.bills where id = p_bill;
  if b.id is null or not public._can_manage_site(b.site_id) then return jsonb_build_object('result', 'not_authorised'); end if;
  if not b.is_simulated then return jsonb_build_object('result', 'provider_not_configured'); end if;
  if b.status = 'paid' then return jsonb_build_object('result', 'already_paid'); end if;
  if p_amount is null or p_amount <= 0 or p_amount > b.amount_kes - b.paid_kes then return jsonb_build_object('result', 'invalid_amount'); end if;
  if v_phone ~ '^0[17][0-9]{8}$' then v_phone := '+254' || substr(v_phone, 2); end if;
  if v_phone !~ '^\+[1-9][0-9]{7,14}$' then return jsonb_build_object('result', 'invalid_phone'); end if;
  if exists (select 1 from public.payments where bill_id = b.id and status = 'pending') then return jsonb_build_object('result', 'already_pending'); end if;
  insert into public.payments (site_id, bill_id, customer_id, amount_kes, method, phone_masked, recorded_by, is_simulated)
  values (b.site_id, b.id, b.customer_id, p_amount, 'mpesa_simulated',
    left(v_phone, 4) || repeat('•', greatest(length(v_phone) - 7, 0)) || right(v_phone, 3), (select auth.uid()), true)
  returning id into v_id;
  perform public._audit((select auth.uid()), 'web', b.site_id, 'payment', v_id, 'payment_requested',
    jsonb_build_object('bill', b.number, 'amount_kes', p_amount, 'method', 'mpesa_simulated'));
  return jsonb_build_object('result', 'ok', 'id', v_id);
end;
$$;

create function public.payment_record_cash(p_bill uuid, p_amount numeric, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b public.bills;
  v_id uuid;
begin
  select * into b from public.bills where id = p_bill;
  if b.id is null or not public._can_manage_site(b.site_id) then return jsonb_build_object('result', 'not_authorised'); end if;
  if b.status = 'paid' then return jsonb_build_object('result', 'already_paid'); end if;
  if p_amount is null or p_amount <= 0 or p_amount > b.amount_kes - b.paid_kes then return jsonb_build_object('result', 'invalid_amount'); end if;
  insert into public.payments (site_id, bill_id, customer_id, amount_kes, method, provider_reference, recorded_by, is_simulated)
  values (b.site_id, b.id, b.customer_id, p_amount, 'cash', left(nullif(btrim(coalesce(p_note, '')), ''), 60), (select auth.uid()), b.is_simulated)
  returning id into v_id;
  perform public._payment_confirm(v_id, null);
  return jsonb_build_object('result', 'ok', 'id', v_id);
end;
$$;

-- The simulated M-Pesa provider (demonstration sites only): confirms a pending request after about 10 seconds.
create function public._payments_simulated_tick() returns void
language plpgsql security definer set search_path = '' as $$
declare
  p record;
begin
  for p in select id from public.payments where method = 'mpesa_simulated' and status = 'pending'
           and requested_at < now() - interval '8 seconds' order by requested_at limit 50 loop
    perform public._payment_confirm(p.id, 'SIM' || upper(substr(md5(p.id::text), 1, 7)));
  end loop;
end;
$$;

-- Read model for the dashboard tiles and the billing screen (providers only; county gets null).
create function public.billing_summary(p_sites uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  with s as (select id from public.sites where id = any (p_sites) and public._can_manage_site(id)),
  month as (select date_trunc('month', now() at time zone 'Africa/Nairobi')::date as m)
  select case when not exists (select 1 from s) then null else jsonb_build_object(
    'customers', (select count(*) from public.customers c join s on s.id = c.site_id where c.status = 'active'),
    'customers_new_month', (select count(*) from public.customers c join s on s.id = c.site_id, month where c.created_at >= month.m),
    'meters', (select count(*) from public.meters m join s on s.id = m.site_id where m.status = 'active'),
    'today_m3', (select coalesce(sum(today_m3), 0) from public.meter_status ms join s on s.id = ms.site_id),
    'higher', (select count(*) from public.meter_status ms join s on s.id = ms.site_id where usage_status = 'higher'),
    'by_zone', coalesce((select jsonb_agg(z order by z.m3 desc) from (
        select ms.zone, round(sum(ms.today_m3), 1) as m3 from public.meter_status ms join s on s.id = ms.site_id
        where ms.zone is not null group by ms.zone) z), '[]'),
    'last_month', (select jsonb_build_object('month', to_char(month.m - interval '1 month', 'Mon YYYY'),
        'billed', coalesce(sum(b.amount_kes), 0), 'collected', coalesce(sum(b.paid_kes), 0), 'bills', count(*))
      from public.bills b join s on s.id = b.site_id, month where b.period_start = (month.m - interval '1 month')::date group by month.m),
    'outstanding', (select coalesce(sum(b.amount_kes - b.paid_kes), 0) from public.bills b join s on s.id = b.site_id where b.status <> 'paid'),
    'collected_month', (select coalesce(sum(p.amount_kes), 0) from public.payments p join s on s.id = p.site_id, month
      where p.status = 'confirmed' and p.confirmed_at >= month.m),
    'recent_readings', coalesce((select jsonb_agg(r) from (
        select ms.serial, ms.customer, ms.latest_m3, ms.today_m3, ms.usage_status from public.meter_status ms join s on s.id = ms.site_id
        order by ms.latest_at desc nulls last, ms.serial limit 5) r), '[]')) end;
$$;

-- Grants -------------------------------------------------------------------------------------------------------------
revoke all on function public._current_tariff(uuid), public._meter_at(uuid, timestamptz), public._meters_tick(),
  public._bill_customer(uuid, date, uuid), public._bills_monthly_tick(), public._payment_confirm(uuid, text),
  public._payments_simulated_tick() from public, anon, authenticated;
revoke all on function public.customer_save(uuid, uuid, text, text, text, text, text, boolean), public.meter_reading_add(uuid, numeric),
  public.bills_generate(uuid, date), public.tariff_set(uuid, numeric, numeric), public.payment_request(uuid, text, numeric),
  public.payment_record_cash(uuid, numeric, text), public.billing_summary(uuid[]) from public, anon;
grant execute on function public.customer_save(uuid, uuid, text, text, text, text, text, boolean), public.meter_reading_add(uuid, numeric),
  public.bills_generate(uuid, date), public.tariff_set(uuid, numeric, numeric), public.payment_request(uuid, text, numeric),
  public.payment_record_cash(uuid, numeric, text), public.billing_summary(uuid[]) to authenticated;
grant execute on function public._money(numeric) to authenticated;

-- Templates (customers by SMS: plain, short, EN + SW) ----------------------------------------------------------------
insert into public.notification_templates (event_type, audience, locale, title, body, channels, description) values
  ('bill_issued', 'community', 'en', 'Water bill {number}',
   E'AquaSentinel water bill {month}\nAccount {account}: {usage} m3\nAmount: {amount}\nDue: {due}\nRef {number}',
   array['sms'], 'A customer''s monthly water bill.'),
  ('bill_issued', 'community', 'sw', 'Bili ya maji {number}',
   E'AquaSentinel bili ya maji {month}\nAkaunti {account}: {usage} m3\nKiasi: {amount}\nTarehe ya mwisho: {due}\nRef {number}',
   array['sms'], 'A customer''s monthly water bill.'),
  ('payment_received', 'community', 'en', 'Payment received {receipt}',
   E'AquaSentinel: payment of {amount} received for bill {number}. Receipt {receipt}. Balance: {balance}. Thank you.',
   array['sms'], 'A customer''s payment is confirmed.'),
  ('payment_received', 'community', 'sw', 'Malipo yamepokelewa {receipt}',
   E'AquaSentinel: malipo ya {amount} yamepokelewa kwa bili {number}. Risiti {receipt}. Salio: {balance}. Asante.',
   array['sms'], 'A customer''s payment is confirmed.')
on conflict (event_type, audience, locale) do nothing;

alter publication supabase_realtime add table public.customers, public.meters, public.meter_readings, public.bills, public.payments, public.tariffs;

select cron.schedule('aquasentinel-meters', '*/15 * * * *', 'select public._meters_tick()');
select cron.schedule('aquasentinel-payments', '10 seconds', 'select public._payments_simulated_tick()');
select cron.schedule('aquasentinel-billing', '5 0 1 * *', 'select public._bills_monthly_tick()');

-- Demonstration (simulated sites only): customers across four zones, smart meters, 35 days of readings, the KSh 100/m³
-- tariff (owner's choice), last month's bills and some payments. Names are illustrative; the numbers are placeholder
-- numbers that are never texted (contacts of demonstration sites are recorded only).
do $$
declare
  s record;
  v_names text[] := array['Peter Muli', 'Jane Nduku', 'David Muthoka', 'Grace Mwania', 'Joseph Kioko', 'Mary Mutheu',
    'John Musyoka', 'Esther Mwikali', 'Daniel Kyalo', 'Agnes Ndinda', 'Samuel Mutua', 'Ruth Kanini', 'Stephen Wambua',
    'Lucy Mumbua', 'Patrick Nzioka', 'Faith Kavata', 'James Mwendwa', 'Alice Syokau', 'Paul Kilonzo', 'Rose Mwende',
    'Simon Mbithi', 'Catherine Ndunge', 'Francis Kimeu', 'Beatrice Wayua', 'Michael Mulwa', 'Joyce Kalondu', 'Peter Nthenge',
    'Elizabeth Mueni', 'Charles Makau', 'Margaret Nzisa', 'George Kitavi', 'Teresia Mbula', 'Anthony Musau', 'Josephine Wavinya'];
  v_zones text[] := array['Ngomano Centre', 'Upper Ngomano', 'Lower Ngomano', 'Kikumbulyu'];
  v_kind text;
  v_cust uuid;
  v_meter uuid;
  v_contact uuid;
  v_total numeric;
  v_rate numeric;
  i int;
  h int;
begin
  for s in select id from public.sites where is_simulated loop
    continue when exists (select 1 from public.customers where site_id = s.id);
    insert into public.tariffs (site_id, price_per_m3, fixed_charge, effective_from) values (s.id, 100, 0, now() - interval '60 days');
    for i in 1 .. array_length(v_names, 1) + 2 loop
      v_kind := case when i = array_length(v_names, 1) + 1 then 'water_point' when i = array_length(v_names, 1) + 2 then 'institution'
                     when i % 9 = 0 then 'farm' else 'household' end;
      insert into public.community_contacts (site_id, full_name, phone_e164, consent_source, locale)
      values (s.id, case when i <= array_length(v_names, 1) then v_names[i] else case v_kind when 'water_point' then 'Kiosk attendant' else 'School bursar' end end,
        '+254700000' || lpad((100 + i)::text, 3, '0'), 'Demonstration customer (simulated)', case when i % 3 = 0 then 'en' else 'sw' end)
      on conflict (site_id, phone_e164) do update set full_name = excluded.full_name
      returning id into v_contact;
      insert into public.customers (site_id, account_no, full_name, phone_e164, kind, zone, contact_id, is_simulated, created_at)
      values (s.id, 'NGM-' || lpad(i::text, 4, '0'),
        case when i <= array_length(v_names, 1) then v_names[i] when v_kind = 'water_point' then 'Ngomano Centre water kiosk' else 'Ngomano Primary School' end,
        '+254700000' || lpad((100 + i)::text, 3, '0'), v_kind, v_zones[1 + (i % 4)], v_contact, true,
        now() - make_interval(days => case when i > 30 then 10 else 120 end))
      returning id into v_cust;
      insert into public.meters (site_id, customer_id, serial, installed_on, is_simulated)
      values (s.id, v_cust, 'NM-' || (4586 + i)::text, current_date - 120, true) returning id into v_meter;
      v_rate := case v_kind when 'farm' then 2.4 when 'water_point' then 4.8 when 'institution' then 1.6 else 0.38 end
                * (0.75 + (abs(hashtext(v_meter::text)) % 50) / 100.0);
      v_total := 200 + (abs(hashtext(v_cust::text)) % 1300);
      -- one reading every 3 hours for 35 days, following the daily pattern
      for h in reverse 280 .. 0 loop
        v_total := v_total + round(v_rate / 8.0 * case when extract(hour from (now() - make_interval(hours => h * 3)) at time zone 'Africa/Nairobi') between 6 and 9 then 2.0
          when extract(hour from (now() - make_interval(hours => h * 3)) at time zone 'Africa/Nairobi') between 17 and 20 then 1.6 else 0.7 end
          * (0.7 + (abs(hashtext(v_meter::text || h::text)) % 60) / 100.0), 3);
        insert into public.meter_readings (meter_id, site_id, reading_m3, read_at, source)
        values (v_meter, s.id, v_total, now() - make_interval(hours => h * 3), 'simulated');
      end loop;
    end loop;
    -- one customer uses much more today (an abnormal-consumption example for the insights)
    update public.meter_readings r set reading_m3 = r.reading_m3 + 1.9
    from public.meters m where m.id = r.meter_id and m.site_id = s.id and m.serial = 'NM-4589' and r.read_at > now() - interval '2 hours';
  end loop;
end $$;

-- Last month's bills for the demonstration (history, so no SMS is queued for them).
insert into public.bills (site_id, customer_id, meter_id, number, period_start, period_end, opening_m3, closing_m3, usage_m3,
  price_per_m3, fixed_charge, amount_kes, due_on, issued_at, is_simulated)
select c.site_id, c.id, m.id,
  'INV-' || to_char(p.start, 'YYYYMM') || '-' || lpad(row_number() over (partition by c.site_id order by c.account_no)::text, 4, '0'),
  p.start, (p.start + interval '1 month')::date - 1, o.v, cl.v, greatest(cl.v - o.v, 0), 100, 0, round(greatest(cl.v - o.v, 0) * 100, 0),
  (p.start + interval '1 month')::date + 14, (p.start + interval '1 month') + interval '6 hours', true
from public.customers c join public.meters m on m.customer_id = c.id
cross join (select (date_trunc('month', now() at time zone 'Africa/Nairobi') - interval '1 month')::date as start) p
cross join lateral (select coalesce(public._meter_at(m.id, p.start::timestamp at time zone 'Africa/Nairobi'),
  (select min(reading_m3) from public.meter_readings r where r.meter_id = m.id)) as v) o
cross join lateral (select public._meter_at(m.id, (p.start + interval '1 month')::timestamp at time zone 'Africa/Nairobi') as v) cl
where c.is_simulated and cl.v is not null
on conflict (customer_id, period_start) do nothing;

insert into public.payments (site_id, bill_id, customer_id, amount_kes, method, phone_masked, provider_reference, status, receipt_no,
  requested_at, confirmed_at, is_simulated)
select b.site_id, b.id, b.customer_id, b.amount_kes, case when abs(hashtext(b.id::text)) % 4 = 0 then 'cash' else 'mpesa_simulated' end,
  '+254•••••' || right(c.phone_e164, 3), 'SIM' || upper(substr(md5(b.id::text), 1, 7)), 'confirmed',
  'RCT-' || to_char(b.issued_at + interval '3 days', 'YYMMDD') || '-' || upper(substr(md5(b.number), 1, 6)),
  b.issued_at + interval '3 days', b.issued_at + interval '3 days', true
from public.bills b join public.customers c on c.id = b.customer_id
where b.is_simulated and b.amount_kes > 0 and abs(hashtext(b.number)) % 100 < 70
  and not exists (select 1 from public.payments x where x.bill_id = b.id);
update public.bills b set paid_kes = b.amount_kes, status = 'paid'
where b.is_simulated and exists (select 1 from public.payments p where p.bill_id = b.id and p.status = 'confirmed') and b.status <> 'paid';
