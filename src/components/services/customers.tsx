"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { ChevronRight, Gauge, Pencil, Plus, ReceiptText, Search, Smartphone, UserRound } from "lucide-react";
import { ConfirmIdentity } from "@/components/auth/confirm-identity";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/eyebrow";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/lib/auth/session";
import { must, useLive } from "@/lib/comms/use-live";
import {
  BILL_STATUS, CUSTOMER_KINDS, METHOD, USAGE_STATUS, kes, m3, maskPhone, month,
  type BillStatus, type CustomerKind, type PaymentMethod, type UsageStatus,
} from "@/lib/billing/format";
import { getSupabase } from "@/lib/supabase/client";
import { cn } from "@/lib/cn";
import { useCanManage, useScopeSites, type ScopeSite } from "@/components/ops/use-scope-sites";

export interface Customer {
  id: string; site_id: string; account_no: string; full_name: string; phone_e164: string | null; kind: CustomerKind; zone: string;
  status: "active" | "disconnected"; contact_id: string | null; created_at: string; profile_id: string | null;
  meter: { serial: string; latest_m3: number | null; today_m3: number; usage_status: UsageStatus } | null;
  balance: number;
}
const ERRORS: Record<string, string> = {
  not_authorised: "You cannot change customers on this water system.",
  name_required: "Enter the customer's name (2 to 80 characters).",
  invalid_phone: "Enter a valid mobile number, for example 0712 345 678.",
  invalid_kind: "Choose the type of customer.",
  zone_required: "Enter the zone or village.",
  meter_taken: "This meter number already belongs to another customer.",
  not_found: "This customer no longer exists.",
};
const field = "mt-1 block w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-base";
const PAGE = 15;

/** Load every customer in scope with its meter's latest status and the balance still owed (RLS: providers only). */
export function useCustomers(ids: string[]) {
  const key = ids.join(",");
  return useLive<Customer[]>(ids.length === 1 ? ids[0] : null, ["customers", "meters", "bills", "payments"], async () => {
    if (!key) return [];
    const db = getSupabase()!;
    const sites = key.split(",");
    const [c, ms, b] = await Promise.all([
      db.from("customers").select("id, site_id, account_no, full_name, phone_e164, kind, zone, status, contact_id, created_at, profile_id").in("site_id", sites).order("account_no"),
      db.from("meter_status").select("customer_id, serial, latest_m3, today_m3, usage_status").in("site_id", sites),
      db.from("bills").select("customer_id, amount_kes, paid_kes").in("site_id", sites).neq("status", "paid"),
    ]);
    const meters = new Map((must(ms) as { customer_id: string; serial: string; latest_m3: number | null; today_m3: number; usage_status: UsageStatus }[]).map((m) => [m.customer_id, m]));
    const owed = new Map<string, number>();
    for (const x of must(b) as { customer_id: string; amount_kes: number; paid_kes: number }[]) owed.set(x.customer_id, (owed.get(x.customer_id) ?? 0) + Number(x.amount_kes) - Number(x.paid_kes));
    return (must(c) as Omit<Customer, "meter" | "balance">[]).map((x) => ({ ...x, meter: meters.get(x.id) ?? null, balance: owed.get(x.id) ?? 0 }));
  }, key);
}

/**
 * Customers (owner's brief 18 Dec 2026): households, farms, water points and institutions served by a water system,
 * including people with ordinary phones (bills and receipts reach them by SMS). Search, zone filter, add and edit
 * (recent code, audited), and each customer's meter, bills and payments. Providers only; the database decides.
 */
export function Customers() {
  const { data: sites } = useScopeSites();
  const canManage = useCanManage();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const siteParam = params.get("site");
  const ids = (sites ?? []).map((s) => s.id).filter((id) => !siteParam || id === siteParam);
  const { data, failed, reload } = useCustomers(ids);
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [editing, setEditing] = useState<Customer | "new" | null>(null);
  const [page, setPage] = useState(0);
  const open = params.get("customer");
  const managed = (sites ?? []).filter((s) => canManage(s.id));
  const zone = params.get("zone");
  const kind = params.get("kind");

  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (v) next.set(k, v); else next.delete(k);
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  };

  const q = query.trim().toLowerCase();
  const rows = (data ?? []).filter((c) => (!zone || c.zone === zone) && (!kind || c.kind === kind)
    && (!q || c.full_name.toLowerCase().includes(q) || c.account_no.toLowerCase().includes(q) || (c.meter?.serial ?? "").toLowerCase().includes(q)
      || (c.phone_e164 ?? "").replace(/\D/g, "").includes(q.replace(/\D/g, "") || "x")));
  const zones = [...new Set((data ?? []).map((c) => c.zone))].sort();
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const shown = rows.slice(page * PAGE, page * PAGE + PAGE);
  const selected = (data ?? []).find((c) => c.id === open) ?? null;
  const multi = (sites?.length ?? 0) > 1;
  const owed = (data ?? []).reduce((a, c) => a + c.balance, 0);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>Services</Eyebrow>
          <h1 className="type-h1 mt-2">Customers</h1>
          {data && (
            <p className="mt-1 text-sm text-ink-muted">
              {data.length} customers · {data.filter((c) => c.kind === "household").length} households · {data.filter((c) => c.contact_id).length} receive SMS · {kes(owed)} owed
            </p>
          )}
        </div>
        {managed.length > 0 && <Button variant="primary" onClick={() => setEditing("new")}><Plus className="size-4" aria-hidden />Add customer</Button>}
      </header>

      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-0 flex-1 basis-60">
          <span className="sr-only">Search customers</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-subtle" aria-hidden />
          <input value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} placeholder="Search by name, account, meter or number"
            className="min-h-11 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-sm" />
        </label>
        <label>
          <span className="sr-only">Zone</span>
          <select className="min-h-11 rounded-xl border border-line bg-surface px-3 text-sm" value={zone ?? ""} onChange={(e) => { setParam("zone", e.target.value || null); setPage(0); }}>
            <option value="">All zones</option>
            {zones.map((z) => <option key={z} value={z}>{z}</option>)}
          </select>
        </label>
        <label>
          <span className="sr-only">Type</span>
          <select className="min-h-11 rounded-xl border border-line bg-surface px-3 text-sm" value={kind ?? ""} onChange={(e) => { setParam("kind", e.target.value || null); setPage(0); }}>
            <option value="">All types</option>
            {Object.entries(CUSTOMER_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        {multi && (
          <label>
            <span className="sr-only">Water system</span>
            <select className="min-h-11 rounded-xl border border-line bg-surface px-3 text-sm" value={siteParam ?? ""} onChange={(e) => setParam("site", e.target.value || null)}>
              <option value="">All water systems</option>
              {sites!.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        )}
      </div>

      {failed && !data ? (
        <p role="alert" className="rounded-2xl border border-line bg-surface p-5 text-sm text-ink-muted">
          Customers could not be loaded. <button onClick={() => void reload()} className="font-semibold text-accent hover:underline">Try again</button>
        </p>
      ) : !data ? (
        <div className="h-48 animate-pulse rounded-2xl bg-surface-muted" aria-label="Loading" />
      ) : data.length === 0 ? (
        <p className="rounded-2xl border border-line bg-surface p-5 text-sm text-ink-muted">
          No customers yet{managed.length ? ". Use Add customer to register a household, farm or water point." : " that you can see."}
        </p>
      ) : (
        <section aria-label="Customers" className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          {rows.length === 0 ? <p className="px-5 py-4 text-sm text-ink-muted">No customer matches. Clear the search or filters.</p> : (
            <table className="w-full text-sm">
              <thead><tr className="border-b border-line text-left text-xs text-ink-subtle">
                <th className="px-5 py-2.5 font-medium">Customer</th>
                <th className="hidden px-2 py-2.5 font-medium md:table-cell">Zone</th>
                <th className="hidden px-2 py-2.5 font-medium lg:table-cell">Meter</th>
                <th className="hidden px-2 py-2.5 text-right font-medium sm:table-cell">Today</th>
                <th className="px-2 py-2.5 text-right font-medium">Balance</th>
                <th className="w-10 px-2 py-2.5"><span className="sr-only">Open</span></th>
              </tr></thead>
              <tbody>
                {shown.map((c) => (
                  <tr key={c.id} className="cursor-pointer border-b border-line last:border-0 hover:bg-surface-muted/60" onClick={() => setParam("customer", c.id)}>
                    <td className="px-5 py-3">
                      <button type="button" className="text-left font-medium text-ink hover:underline" onClick={(e) => { e.stopPropagation(); setParam("customer", c.id); }}>{c.full_name}</button>
                      <span className="block text-xs text-ink-muted">{c.account_no} · {CUSTOMER_KINDS[c.kind]}<span className="md:hidden"> · {c.zone}</span>{c.status === "disconnected" ? " · Disconnected" : ""}</span>
                    </td>
                    <td className="hidden px-2 py-3 text-ink-muted md:table-cell">{c.zone}</td>
                    <td className="hidden px-2 py-3 lg:table-cell">
                      {c.meter ? <span className="inline-flex items-center gap-2"><span className="tabular-nums text-ink">{c.meter.serial}</span>
                        {c.meter.usage_status !== "normal" && <Badge tone={USAGE_STATUS[c.meter.usage_status].tone}>{USAGE_STATUS[c.meter.usage_status].label}</Badge>}</span>
                        : <span className="text-ink-subtle">No meter</span>}
                    </td>
                    <td className="hidden px-2 py-3 text-right tabular-nums text-ink-muted sm:table-cell">{c.meter ? m3(c.meter.today_m3) : "–"}</td>
                    <td className={cn("px-2 py-3 text-right tabular-nums", c.balance > 0 ? "font-semibold text-ink" : "text-ink-muted")}>{c.balance > 0 ? kes(c.balance) : "Paid up"}</td>
                    <td className="px-2 py-3 text-ink-subtle"><ChevronRight className="size-4" aria-hidden /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {pages > 1 && (
            <div className="flex items-center justify-between border-t border-line px-5 py-2 text-sm text-ink-muted">
              <span>{page * PAGE + 1}–{Math.min(rows.length, page * PAGE + PAGE)} of {rows.length}</span>
              <span className="flex gap-1">
                <Button variant="ghost" className="min-h-10 px-3" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
                <Button variant="ghost" className="min-h-10 px-3" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Next</Button>
              </span>
            </div>
          )}
        </section>
      )}

      <Sheet open={!!selected && editing === null} onClose={() => setParam("customer", null)} title={selected?.full_name ?? "Customer"}>
        {selected && <CustomerDetail customer={selected} canEdit={canManage(selected.site_id)} onEdit={() => setEditing(selected)} />}
      </Sheet>
      <Sheet open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? "Add customer" : "Edit customer"}>
        {editing !== null && (
          <CustomerForm key={editing === "new" ? "new" : editing.id} customer={editing === "new" ? null : editing} sites={managed}
            defaultSite={siteParam ?? managed[0]?.id ?? ""} zones={zones} onDone={() => { setEditing(null); void reload(); }} />
        )}
      </Sheet>
    </div>
  );
}

interface CustomerBill { id: string; number: string; period_start: string; usage_m3: number; amount_kes: number; paid_kes: number; status: BillStatus; due_on: string }
interface CustomerPayment { id: string; receipt_no: string | null; amount_kes: number; method: PaymentMethod; status: string; confirmed_at: string | null; requested_at: string }

function CustomerDetail({ customer: c, canEdit, onEdit }: { customer: Customer; canEdit: boolean; onEdit: () => void }) {
  const { data } = useLive<{ bills: CustomerBill[]; payments: CustomerPayment[] }>(c.site_id, ["bills", "payments"], async () => {
    const db = getSupabase()!;
    const [b, p] = await Promise.all([
      db.from("bills").select("id, number, period_start, usage_m3, amount_kes, paid_kes, status, due_on").eq("customer_id", c.id).order("period_start", { ascending: false }).limit(12),
      db.from("payments").select("id, receipt_no, amount_kes, method, status, confirmed_at, requested_at").eq("customer_id", c.id).order("requested_at", { ascending: false }).limit(12),
    ]);
    return { bills: must(b) as CustomerBill[], payments: must(p) as CustomerPayment[] };
  }, c.id);
  return (
    <div className="space-y-5 text-sm">
      <dl className="grid grid-cols-2 gap-3">
        <div><dt className="text-xs text-ink-subtle">Account</dt><dd className="font-medium">{c.account_no}</dd></div>
        <div><dt className="text-xs text-ink-subtle">Type</dt><dd className="font-medium">{CUSTOMER_KINDS[c.kind]}</dd></div>
        <div><dt className="text-xs text-ink-subtle">Zone</dt><dd className="font-medium">{c.zone}</dd></div>
        <div><dt className="text-xs text-ink-subtle">Mobile number</dt><dd className="font-medium tabular-nums">{maskPhone(c.phone_e164)}</dd></div>
        <div className="col-span-2"><dt className="text-xs text-ink-subtle">SMS for bills and service notices</dt>
          <dd className="font-medium">{c.contact_id ? "Yes, consent recorded" : "No"}</dd></div>
      </dl>
      <section className="rounded-2xl border border-line bg-surface p-4">
        <h3 className="flex items-center gap-2 font-semibold"><Gauge className="size-4 text-accent" aria-hidden />Smart meter</h3>
        {c.meter ? (
          <p className="mt-2 text-ink-muted">
            <span className="font-medium text-ink">{c.meter.serial}</span> · reading {m3(c.meter.latest_m3)} · today {m3(c.meter.today_m3)}{" "}
            <Badge tone={USAGE_STATUS[c.meter.usage_status].tone}>{USAGE_STATUS[c.meter.usage_status].label}</Badge>
          </p>
        ) : <p className="mt-2 text-ink-muted">No meter recorded. Add the meter number with Edit.</p>}
      </section>
      <section>
        <h3 className="flex items-center gap-2 font-semibold"><ReceiptText className="size-4 text-accent" aria-hidden />Bills</h3>
        {!data ? <div className="mt-2 h-16 animate-pulse rounded-xl bg-surface-muted" /> : data.bills.length === 0 ? <p className="mt-2 text-ink-muted">No bills yet.</p> : (
          <ul className="mt-2 divide-y divide-line rounded-2xl border border-line bg-surface">
            {data.bills.map((b) => (
              <li key={b.id}>
                <Link href={`/billing?bill=${b.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 hover:bg-surface-muted/60">
                  <span className="min-w-0 flex-1"><span className="font-medium text-ink">{month(b.period_start)}</span><span className="block text-xs text-ink-muted">{b.number} · {m3(b.usage_m3)}</span></span>
                  <span className="tabular-nums">{kes(b.amount_kes)}</span>
                  <Badge tone={BILL_STATUS[b.status].tone}>{BILL_STATUS[b.status].label}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h3 className="font-semibold">Payments</h3>
        {data && (data.payments.length === 0 ? <p className="mt-2 text-ink-muted">No payments yet.</p> : (
          <ul className="mt-2 divide-y divide-line rounded-2xl border border-line bg-surface">
            {data.payments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-3 px-4 py-2.5">
                <span className="min-w-0 flex-1"><span className="font-medium text-ink">{p.receipt_no ?? "Waiting for confirmation"}</span>
                  <span className="block text-xs text-ink-muted">{METHOD[p.method]} · {new Date(p.confirmed_at ?? p.requested_at).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" })}</span></span>
                <span className="tabular-nums">{kes(p.amount_kes)}</span>
              </li>
            ))}
          </ul>
        ))}
      </section>
      <AppAccess customer={c} />
      {canEdit && <Button variant="secondary" onClick={onEdit}><Pencil className="size-4" aria-hidden />Edit customer</Button>}
    </div>
  );
}

const ACCESS_ERRORS: Record<string, string> = {
  invalid_email: "Enter a valid email address.",
  phone_or_email_required: "Add the customer's mobile number (Edit) or enter an email address.",
  already_linked: "This customer already has an account.",
  already_registered: "That number or email already belongs to another account.",
  account_is_staff: "That account works on a water system; customers need their own account.",
  not_authorised: "Only the platform administrator can give app access.",
};

/**
 * A farmer's or household's own sign-in (owner's request, 17 Dec 2026): they then see only their own water, meter,
 * bills and payments, and are told about the water service in the app and by SMS. Platform administrator only;
 * the server route creates the account, the database links it (recent code, audited).
 */
function AppAccess({ customer: c }: { customer: Customer }) {
  const session = useSession();
  const { notify } = useToast();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [reauth, setReauth] = useState(false);
  const [linked, setLinked] = useState(!!c.profile_id);
  const admin = session.status === "signed_in" && !!session.profile?.isPlatformAdmin;
  if (!linked && !admin) return null;

  async function give() {
    setBusy(true);
    const res = await fetch(`/api/admin/customers/${c.id}/access`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: email.trim() || null }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { result?: string } | null;
    setBusy(false);
    if (body?.result === "reauth_required") return setReauth(true);
    if (!res?.ok || body?.result !== "ok") return notify("error", ACCESS_ERRORS[body?.result ?? ""] ?? "Could not give app access. Try again.");
    setLinked(true);
    notify("success", `${c.full_name} can now sign in with a code sent to ${email.trim() ? "their email" : "their phone"}.`);
  }

  return (
    <section className="rounded-2xl border border-line bg-surface p-4">
      <h3 className="flex items-center gap-2 font-semibold"><Smartphone className="size-4 text-accent" aria-hidden />App access</h3>
      {linked ? (
        <p className="mt-2 text-ink-muted">Has an account: signs in with a code and sees only their own water, meter, bills and payments.</p>
      ) : (
        <>
          <p className="mt-2 text-ink-muted">Let this customer sign in to see their own water, meter, bills and payments. Sign-in uses the mobile number on record{c.phone_e164 ? "" : " (none yet)"} or an email.</p>
          <label className="mt-3 block text-sm font-medium">
            Email (optional)
            <input type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)}
              className="mt-1 block min-h-11 w-full rounded-xl border border-line bg-surface px-3 text-base" />
          </label>
          <Button variant="secondary" className="mt-3" loading={busy} disabled={!c.phone_e164 && !email.trim()} onClick={() => void give()}>
            <UserRound className="size-4" aria-hidden />Give app access
          </Button>
        </>
      )}
      <ConfirmIdentity open={reauth} onClose={() => setReauth(false)} onConfirmed={() => { setReauth(false); void give(); }} />
    </section>
  );
}

function CustomerForm({ customer, sites, defaultSite, zones, onDone }: { customer: Customer | null; sites: ScopeSite[]; defaultSite: string; zones: string[]; onDone: () => void }) {
  const { notify } = useToast();
  const [site, setSite] = useState(customer?.site_id ?? defaultSite);
  const [name, setName] = useState(customer?.full_name ?? "");
  const [phone, setPhone] = useState(customer?.phone_e164 ?? "");
  const [kind, setKind] = useState<CustomerKind>(customer?.kind ?? "household");
  const [zone, setZone] = useState(customer?.zone ?? zones[0] ?? "");
  const [meter, setMeter] = useState(customer?.meter?.serial ?? "");
  const [consent, setConsent] = useState(!!customer?.contact_id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reauth, setReauth] = useState(false);

  async function save() {
    setBusy(true);
    setError(null);
    const { data, error: e } = await getSupabase()!.rpc("customer_save", {
      p_id: customer?.id ?? null, p_site: site, p_name: name, p_phone: phone || null, p_kind: kind, p_zone: zone,
      p_meter_serial: meter || null, p_sms_consent: consent && !!phone,
    });
    setBusy(false);
    if (e) return setError("Could not reach the server. Check your connection and try again.");
    const result = (data as { result: string }).result;
    if (result === "reauth_required") return setReauth(true);
    if (result !== "ok") return setError(ERRORS[result] ?? "The customer was not saved.");
    notify("success", customer ? "Customer updated." : "Customer added.");
    onDone();
  }

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {!customer && sites.length > 1 && (
        <label className="block text-sm font-medium">Water system
          <select className={field} value={site} onChange={(e) => setSite(e.target.value)}>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        </label>
      )}
      <label className="block text-sm font-medium">Name<input className={field} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required autoComplete="off" /></label>
      <label className="block text-sm font-medium">Mobile number <span className="font-normal text-ink-subtle">(optional)</span>
        <input className={field} type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0712 345 678" autoComplete="off" />
      </label>
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-1 size-4" checked={consent} disabled={!phone} onChange={(e) => setConsent(e.target.checked)} />
        <span>The customer agrees to receive bills, receipts and service notices by SMS. They can ask to stop at any time.</span>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm font-medium">Type
          <select className={field} value={kind} onChange={(e) => setKind(e.target.value as CustomerKind)}>{Object.entries(CUSTOMER_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
        <label className="block text-sm font-medium">Zone
          <input className={field} list="zones" value={zone} onChange={(e) => setZone(e.target.value)} maxLength={60} required />
          <datalist id="zones">{zones.map((z) => <option key={z} value={z} />)}</datalist>
        </label>
      </div>
      <label className="block text-sm font-medium">Meter number <span className="font-normal text-ink-subtle">(optional)</span>
        <input className={field} value={meter} onChange={(e) => setMeter(e.target.value)} maxLength={40} placeholder="e.g. NM-4601" />
      </label>
      {error && <p className="text-sm font-medium text-crit" role="alert">{error}</p>}
      <Button type="submit" variant="dark" loading={busy}><UserRound className="size-4" aria-hidden />{customer ? "Save changes" : "Add customer"}</Button>
      <ConfirmIdentity open={reauth} onClose={() => setReauth(false)} onConfirmed={() => { setReauth(false); void save(); }} />
    </form>
  );
}
