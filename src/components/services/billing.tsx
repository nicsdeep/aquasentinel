"use client";

import Image from "next/image";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Banknote, ChevronRight, CircleCheck, LoaderCircle, Pencil, Printer, ReceiptText, Search, Smartphone, Wallet } from "lucide-react";
import { ConfirmIdentity } from "@/components/auth/confirm-identity";
import { KpiTile } from "@/components/admin-dashboard/sections";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Eyebrow } from "@/components/ui/eyebrow";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { must, useLive } from "@/lib/comms/use-live";
import {
  BILL_STATUS, METHOD, PAYMENT_STATUS, collectionRate, kes, lastMonth, m3, month,
  type BillStatus, type PaymentMethod, type PaymentStatus,
} from "@/lib/billing/format";
import { getSupabase } from "@/lib/supabase/client";
import { cn } from "@/lib/cn";
import { useCanManage, useScopeSites, type ScopeSite } from "@/components/ops/use-scope-sites";

interface Bill {
  id: string; site_id: string; customer_id: string; number: string; period_start: string; period_end: string; opening_m3: number;
  closing_m3: number; usage_m3: number; price_per_m3: number; fixed_charge: number; amount_kes: number; paid_kes: number;
  status: BillStatus; due_on: string; issued_at: string; is_simulated: boolean;
  customers: { full_name: string; account_no: string; zone: string; phone_e164: string | null } | null;
}
interface Payment {
  id: string; site_id: string; bill_id: string; amount_kes: number; method: PaymentMethod; phone_masked: string | null; provider_reference: string | null;
  status: PaymentStatus; receipt_no: string | null; requested_at: string; confirmed_at: string | null;
  customers: { full_name: string; account_no: string } | null; bills: { number: string; period_start: string } | null;
}
export interface Tariff { site_id: string; price_per_m3: number; fixed_charge: number; effective_from: string }
interface Data { bills: Bill[]; payments: Payment[]; tariffs: Tariff[] }

const ERRORS: Record<string, string> = {
  not_authorised: "You cannot do this on this water system.",
  provider_not_configured: "M-Pesa is not connected for this water system yet. Record a cash payment instead.",
  already_paid: "This bill is already paid.",
  already_pending: "A payment request is already waiting for confirmation.",
  invalid_amount: "Enter an amount up to the balance due.",
  invalid_phone: "Enter a valid M-Pesa number, for example 0712 345 678.",
  month_not_finished: "Bills are issued after the month ends.",
  no_tariff: "Set the tariff first.",
  invalid_tariff: "Enter a price between KSh 1 and 10,000 per m³.",
};
const field = "mt-1 block w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-base";
const date = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" });

/**
 * Billing & payments (owner's brief and choices, 18 Dec 2026): a flat tariff per m³ (KSh 100, editable), monthly bills
 * from meter readings (deterministic and idempotent; also issued automatically on the 1st), and payments with receipts.
 * Customers are told by SMS. On the demonstration site M-Pesa is a labelled simulated provider; a simulated payment is
 * never shown as real settlement, and real sites record cash until a real provider is approved.
 */
export function Billing() {
  const { data: sites } = useScopeSites();
  const canManage = useCanManage();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const siteParam = params.get("site");
  const ids = (sites ?? []).map((s) => s.id).filter((id) => !siteParam || id === siteParam);
  const key = ids.join(",");
  const { data, failed, reload } = useLive<Data>(ids.length === 1 ? ids[0] : null, ["bills", "payments", "tariffs"], async () => {
    if (!key) return { bills: [], payments: [], tariffs: [] };
    const db = getSupabase()!;
    const s = key.split(",");
    const [b, p, t] = await Promise.all([
      db.from("bills").select("id, site_id, customer_id, number, period_start, period_end, opening_m3, closing_m3, usage_m3, price_per_m3, fixed_charge, amount_kes, paid_kes, status, due_on, issued_at, is_simulated, customers(full_name, account_no, zone, phone_e164)")
        .in("site_id", s).order("period_start", { ascending: false }).order("number").limit(1000),
      db.from("payments").select("id, site_id, bill_id, amount_kes, method, phone_masked, provider_reference, status, receipt_no, requested_at, confirmed_at, customers(full_name, account_no), bills(number, period_start)")
        .in("site_id", s).order("requested_at", { ascending: false }).limit(500),
      db.from("tariffs").select("site_id, price_per_m3, fixed_charge, effective_from").in("site_id", s).order("effective_from", { ascending: false }),
    ]);
    return { bills: must(b) as unknown as Bill[], payments: must(p) as unknown as Payment[], tariffs: must(t) as Tariff[] };
  }, key);
  const [query, setQuery] = useState("");
  const [generate, setGenerate] = useState(false);
  const [tariffOpen, setTariffOpen] = useState(false);
  const tab = params.get("tab") === "payments" ? "payments" : "bills";
  const filter = params.get("status");
  const billId = params.get("bill");
  const receiptNo = params.get("receipt");
  const managed = (sites ?? []).filter((s) => canManage(s.id));
  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (v) next.set(k, v); else next.delete(k);
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  };

  const bills = data?.bills ?? [];
  const latestPeriod = bills[0]?.period_start;
  const periodBills = bills.filter((b) => b.period_start === latestPeriod);
  const billed = periodBills.reduce((a, b) => a + Number(b.amount_kes), 0);
  const collected = periodBills.reduce((a, b) => a + Number(b.paid_kes), 0);
  const outstanding = bills.filter((b) => b.status !== "paid").reduce((a, b) => a + Number(b.amount_kes) - Number(b.paid_kes), 0);
  const rate = collectionRate(billed, collected);
  const tariff = data?.tariffs.find((t) => t.site_id === (siteParam ?? ids[0]));
  const q = query.trim().toLowerCase();
  const shownBills = bills.filter((b) => (!filter || (filter === "unpaid" ? b.status !== "paid" : b.status === filter))
    && (!q || b.number.toLowerCase().includes(q) || (b.customers?.full_name ?? "").toLowerCase().includes(q) || (b.customers?.account_no ?? "").toLowerCase().includes(q)));
  const shownPayments = (data?.payments ?? []).filter((p) => !q || (p.receipt_no ?? "").toLowerCase().includes(q) || (p.customers?.full_name ?? "").toLowerCase().includes(q));
  const bill = bills.find((b) => b.id === billId) ?? null;
  const receipt = (data?.payments ?? []).find((p) => p.receipt_no === receiptNo) ?? null;
  const simulated = (sites ?? []).some((s) => ids.includes(s.id) && s.is_simulated);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>Services</Eyebrow>
          <h1 className="type-h1 mt-2">Billing &amp; payments</h1>
        </div>
        {managed.length > 0 && <Button variant="primary" onClick={() => setGenerate(true)}><ReceiptText className="size-4" aria-hidden />Generate bills</Button>}
      </header>

      {data && (
        <div className="grid gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
          <KpiTile icon={ReceiptText} label={`Billed${latestPeriod ? ` · ${month(latestPeriod)}` : ""}`} value={kes(billed)} sub={`${periodBills.length} bills`} href="/billing" />
          <KpiTile icon={Wallet} label="Collected" value={kes(collected)} sub={rate == null ? "No bills yet" : `${rate}% of the amount billed`} href="/billing?tab=payments" tone={rate != null && rate >= 80 ? "ok" : "warn"} />
          <KpiTile icon={Banknote} label="Outstanding" value={kes(outstanding)} sub={`${bills.filter((b) => b.status !== "paid").length} unpaid bills`} href="/billing?status=unpaid" tone={outstanding ? "warn" : "ok"} />
          <button type="button" onClick={() => managed.length && setTariffOpen(true)} disabled={!managed.length}
            className="flex min-h-28 items-center gap-3 rounded-3xl border border-line bg-surface p-4 text-left shadow-card enabled:hover:border-accent/40">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-info-soft text-info"><Pencil className="size-5" aria-hidden /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm text-ink-muted">Tariff</span>
              <span className="block text-2xl font-semibold tabular-nums">{tariff ? `${kes(tariff.price_per_m3)}/m³` : "Not set"}</span>
              <span className="block text-xs text-ink-subtle">{tariff ? (Number(tariff.fixed_charge) ? `+ ${kes(tariff.fixed_charge)} a month` : "No fixed charge") : "Set a price per m³"}</span>
            </span>
            {managed.length > 0 && <ChevronRight className="size-5 shrink-0 text-ink-subtle" aria-hidden />}
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-full bg-surface-muted p-1" role="tablist" aria-label="Billing">
          {(["bills", "payments"] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setParam("tab", t === "payments" ? "payments" : null)}
              className={cn("min-h-10 rounded-full px-5 text-sm font-medium", tab === t ? "bg-surface text-ink shadow-sm" : "text-ink-muted")}>
              {t === "bills" ? `Bills (${bills.length})` : `Payments (${data?.payments.length ?? 0})`}
            </button>
          ))}
        </div>
        <label className="relative min-w-0 flex-1 basis-56">
          <span className="sr-only">Search</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-subtle" aria-hidden />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tab === "bills" ? "Search by bill, customer or account" : "Search by receipt or customer"}
            className="min-h-11 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-sm" />
        </label>
        {tab === "bills" && (
          <label>
            <span className="sr-only">Status</span>
            <select className="min-h-11 rounded-xl border border-line bg-surface px-3 text-sm" value={filter ?? ""} onChange={(e) => setParam("status", e.target.value || null)}>
              <option value="">All bills</option><option value="unpaid">Unpaid</option><option value="part_paid">Part paid</option><option value="paid">Paid</option>
            </select>
          </label>
        )}
        {(sites?.length ?? 0) > 1 && (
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
          Billing could not be loaded. <button onClick={() => void reload()} className="font-semibold text-accent hover:underline">Try again</button>
        </p>
      ) : !data ? (
        <div className="h-48 animate-pulse rounded-2xl bg-surface-muted" aria-label="Loading" />
      ) : tab === "bills" ? (
        <section aria-label="Bills" className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          {shownBills.length === 0 ? <p className="px-5 py-4 text-sm text-ink-muted">{bills.length ? "No bill matches." : "No bills yet. Bills are issued from meter readings after each month ends."}</p> : (
            <table className="w-full text-sm">
              <thead><tr className="border-b border-line text-left text-xs text-ink-subtle">
                <th className="px-5 py-2.5 font-medium">Customer</th>
                <th className="hidden px-2 py-2.5 font-medium md:table-cell">Bill</th>
                <th className="hidden px-2 py-2.5 text-right font-medium sm:table-cell">Used</th>
                <th className="px-2 py-2.5 text-right font-medium">Amount</th>
                <th className="px-2 py-2.5 font-medium">Status</th>
                <th className="w-8 px-2"><span className="sr-only">Open</span></th>
              </tr></thead>
              <tbody>
                {shownBills.slice(0, 100).map((b) => (
                  <tr key={b.id} className="cursor-pointer border-b border-line last:border-0 hover:bg-surface-muted/60" onClick={() => setParam("bill", b.id)}>
                    <td className="px-5 py-3">
                      <button type="button" className="text-left font-medium text-ink hover:underline" onClick={(e) => { e.stopPropagation(); setParam("bill", b.id); }}>{b.customers?.full_name ?? "Customer"}</button>
                      <span className="block text-xs text-ink-muted">{b.customers?.account_no} · {month(b.period_start)}<span className="md:hidden"> · {b.number}</span></span>
                    </td>
                    <td className="hidden px-2 py-3 tabular-nums text-ink-muted md:table-cell">{b.number}<span className="block text-xs">Due {date(b.due_on)}</span></td>
                    <td className="hidden px-2 py-3 text-right tabular-nums text-ink-muted sm:table-cell">{m3(b.usage_m3)}</td>
                    <td className="px-2 py-3 text-right tabular-nums text-ink">{kes(b.amount_kes)}</td>
                    <td className="px-2 py-3"><Badge tone={BILL_STATUS[b.status].tone}>{BILL_STATUS[b.status].label}</Badge></td>
                    <td className="px-2 py-3 text-ink-subtle"><ChevronRight className="size-4" aria-hidden /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      ) : (
        <section aria-label="Payments" className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          {shownPayments.length === 0 ? <p className="px-5 py-4 text-sm text-ink-muted">No payments yet.</p> : (
            <ul className="divide-y divide-line">
              {shownPayments.slice(0, 100).map((p) => (
                <li key={p.id}>
                  <button type="button" disabled={!p.receipt_no} onClick={() => setParam("receipt", p.receipt_no)}
                    className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-left text-sm enabled:hover:bg-surface-muted/60">
                    <span className="min-w-0 flex-1 basis-48">
                      <span className="font-medium text-ink">{p.customers?.full_name}</span>
                      <span className="block text-xs text-ink-muted">{p.receipt_no ?? "No receipt yet"} · {p.bills?.number} · {METHOD[p.method]}</span>
                    </span>
                    <span className="tabular-nums text-ink">{kes(p.amount_kes)}</span>
                    <Badge tone={PAYMENT_STATUS[p.status].tone}>{PAYMENT_STATUS[p.status].label}</Badge>
                    <span className="w-24 text-right tabular-nums text-ink-muted">{date(p.confirmed_at ?? p.requested_at)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {simulated && (
        <p className="text-xs text-ink-muted">On the demonstration water system, M-Pesa payments go to a simulated provider: no money moves and receipts are not proof of a real payment.</p>
      )}

      <Sheet open={!!bill} onClose={() => setParam("bill", null)} title={bill ? `Bill ${bill.number}` : "Bill"}>
        {bill && <BillDetail bill={bill} payments={(data?.payments ?? []).filter((p) => p.bill_id === bill.id)} canAct={canManage(bill.site_id)}
          onReceipt={(no) => { const next = new URLSearchParams(params.toString()); next.delete("bill"); next.set("receipt", no); router.replace(`${pathname}?${next}`, { scroll: false }); }} />}
      </Sheet>
      <Sheet open={!!receipt} onClose={() => setParam("receipt", null)} title="Receipt">
        {receipt && <Receipt payment={receipt} bill={bills.find((b) => b.id === receipt.bill_id) ?? null} site={(sites ?? []).find((s) => s.id === receipt.site_id)} />}
      </Sheet>
      <GenerateBills open={generate} onClose={() => setGenerate(false)} sites={managed} defaultSite={siteParam ?? managed[0]?.id ?? ""} />
      <Sheet open={tariffOpen} onClose={() => setTariffOpen(false)} title="Tariff">
        {tariffOpen && <TariffForm sites={managed} tariffs={data?.tariffs ?? []} defaultSite={siteParam ?? managed[0]?.id ?? ""} onDone={() => setTariffOpen(false)} />}
      </Sheet>
    </div>
  );
}

function BillDetail({ bill: b, payments, canAct, onReceipt }: { bill: Bill; payments: Payment[]; canAct: boolean; onReceipt: (no: string) => void }) {
  const { notify } = useToast();
  const balance = Math.max(Number(b.amount_kes) - Number(b.paid_kes), 0);
  const [mode, setMode] = useState<"mpesa" | "cash" | null>(null);
  const [phone, setPhone] = useState(b.customers?.phone_e164 ?? "");
  const [amount, setAmount] = useState(String(balance));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = payments.find((p) => p.status === "pending");

  async function pay() {
    setBusy(true);
    setError(null);
    const db = getSupabase()!;
    const { data, error: e } = mode === "mpesa"
      ? await db.rpc("payment_request", { p_bill: b.id, p_phone: phone, p_amount: Number(amount) })
      : await db.rpc("payment_record_cash", { p_bill: b.id, p_amount: Number(amount), p_note: note || null });
    setBusy(false);
    if (e) return setError("Could not reach the server. Check your connection and try again.");
    const result = (data as { result: string }).result;
    if (result !== "ok") return setError(ERRORS[result] ?? "The payment was not recorded.");
    notify("success", mode === "mpesa" ? "Payment request sent. Waiting for M-Pesa (simulated) to confirm." : "Cash payment recorded. Receipt issued.");
    setMode(null);
  }

  return (
    <div className="space-y-5 text-sm">
      <div className="flex items-center justify-between gap-3">
        <div><p className="font-semibold text-ink">{b.customers?.full_name}</p><p className="text-ink-muted">{b.customers?.account_no} · {b.customers?.zone}</p></div>
        <Badge tone={BILL_STATUS[b.status].tone}>{BILL_STATUS[b.status].label}</Badge>
      </div>
      <dl className="divide-y divide-line rounded-2xl border border-line bg-surface">
        {[
          ["Period", `${date(b.period_start)} – ${date(b.period_end)}`],
          ["Meter readings", `${m3(b.opening_m3)} → ${m3(b.closing_m3)}`],
          ["Water used", m3(b.usage_m3)],
          ["Tariff", `${kes(b.price_per_m3)} per m³${Number(b.fixed_charge) ? ` + ${kes(b.fixed_charge)}` : ""}`],
          ["Amount", kes(b.amount_kes)],
          ["Paid", kes(b.paid_kes)],
          ["Balance", kes(balance)],
          ["Due", date(b.due_on)],
        ].map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 px-4 py-2"><dt className="text-ink-muted">{k}</dt><dd className={cn("text-right tabular-nums", k === "Balance" && "font-semibold")}>{v}</dd></div>
        ))}
      </dl>

      {pending && (
        <p className="flex items-center gap-2 rounded-2xl bg-warn-soft px-4 py-3 text-warn" role="status">
          <LoaderCircle className="size-4 animate-spin" aria-hidden />Waiting for {METHOD[pending.method]} to confirm {kes(pending.amount_kes)}…
        </p>
      )}

      {payments.filter((p) => p.status === "confirmed").length > 0 && (
        <section>
          <h3 className="font-semibold">Payments</h3>
          <ul className="mt-2 divide-y divide-line rounded-2xl border border-line bg-surface">
            {payments.filter((p) => p.status === "confirmed").map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => p.receipt_no && onReceipt(p.receipt_no)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-surface-muted/60">
                  <CircleCheck className="size-4 shrink-0 text-ok" aria-hidden />
                  <span className="min-w-0 flex-1"><span className="font-medium">{p.receipt_no}</span><span className="block text-xs text-ink-muted">{METHOD[p.method]} · {date(p.confirmed_at!)}</span></span>
                  <span className="tabular-nums">{kes(p.amount_kes)}</span>
                  <ChevronRight className="size-4 text-ink-subtle" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {canAct && balance > 0 && !pending && (mode === null ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="dark" onClick={() => setMode("mpesa")} disabled={!b.is_simulated} title={b.is_simulated ? undefined : "M-Pesa is not connected for this water system yet"}>
            <Smartphone className="size-4" aria-hidden />{b.is_simulated ? "Request M-Pesa (simulated)" : "M-Pesa not connected"}
          </Button>
          <Button variant="secondary" onClick={() => setMode("cash")}><Banknote className="size-4" aria-hidden />Record cash payment</Button>
        </div>
      ) : (
        <form className="space-y-3 rounded-2xl border border-line bg-surface p-4" onSubmit={(e) => { e.preventDefault(); void pay(); }}>
          <h3 className="font-semibold">{mode === "mpesa" ? "Request M-Pesa payment (simulated)" : "Record cash payment"}</h3>
          {mode === "mpesa" && (
            <label className="block text-sm font-medium">M-Pesa number<input className={field} type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required placeholder="0712 345 678" /></label>
          )}
          <label className="block text-sm font-medium">Amount (KSh)<input className={field} type="number" min="1" step="1" max={balance} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} required /></label>
          {mode === "cash" && <label className="block text-sm font-medium">Note <span className="font-normal text-ink-subtle">(optional)</span><input className={field} value={note} onChange={(e) => setNote(e.target.value)} maxLength={60} /></label>}
          {mode === "mpesa" && <p className="text-xs text-ink-muted">Demonstration: a simulated provider confirms in about 10 seconds. No money moves.</p>}
          {error && <p className="text-sm font-medium text-crit" role="alert">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="dark" loading={busy}>{mode === "mpesa" ? "Send request" : "Record payment"}</Button>
            <Button type="button" variant="ghost" onClick={() => { setMode(null); setError(null); }}>Cancel</Button>
          </div>
        </form>
      ))}
    </div>
  );
}

/** A printable receipt (Printer prints only the receipt). Simulated payments say so on the receipt itself. */
function Receipt({ payment: p, bill, site }: { payment: Payment; bill: Bill | null; site?: ScopeSite }) {
  return (
    <div className="space-y-4">
      <div className="as-print rounded-2xl border border-line bg-surface p-5 text-sm text-ink">
        <div className="flex items-center justify-between gap-3 border-b border-line pb-3">
          <Image src="/brand/logo.png" alt="AquaSentinel" width={140} height={36} className="h-8 w-auto" />
          <span className="text-right text-xs text-ink-muted">Receipt<br /><span className="font-semibold text-ink">{p.receipt_no}</span></span>
        </div>
        <dl className="mt-3 space-y-1.5">
          {[
            ["Water system", site?.name ?? ""],
            ["Customer", `${p.customers?.full_name ?? ""} (${p.customers?.account_no ?? ""})`],
            ["Bill", `${p.bills?.number ?? ""}${p.bills ? ` · ${month(p.bills.period_start)}` : ""}`],
            ["Paid on", p.confirmed_at ? new Date(p.confirmed_at).toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short" }) : "–"],
            ["Method", METHOD[p.method]],
            ...(p.provider_reference ? [["Reference", p.provider_reference]] : []),
            ...(p.phone_masked ? [["Phone", p.phone_masked]] : []),
            ["Balance after payment", bill ? kes(Math.max(Number(bill.amount_kes) - Number(bill.paid_kes), 0)) + (bill.status === "paid" ? " (paid in full)" : "") : "–"],
          ].map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-ink-muted">{k}</dt><dd className="text-right">{v}</dd></div>)}
        </dl>
        <p className="mt-4 flex items-baseline justify-between border-t border-line pt-3"><span className="font-semibold">Amount received</span><span className="text-2xl font-semibold tabular-nums">{kes(p.amount_kes)}</span></p>
        {p.method === "mpesa_simulated" && <p className="mt-3 rounded-xl bg-surface-muted px-3 py-2 text-xs text-ink-muted">Demonstration receipt from a simulated M-Pesa provider. No money was transferred.</p>}
      </div>
      <Button variant="secondary" onClick={() => window.print()}><Printer className="size-4" aria-hidden />Print receipt</Button>
    </div>
  );
}

function GenerateBills({ open, onClose, sites, defaultSite }: { open: boolean; onClose: () => void; sites: ScopeSite[]; defaultSite: string }) {
  const { notify } = useToast();
  const [site, setSite] = useState(defaultSite);
  const [period, setPeriod] = useState(lastMonth().slice(0, 7));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run() {
    setBusy(true);
    setError(null);
    const { data, error: e } = await getSupabase()!.rpc("bills_generate", { p_site: site || defaultSite, p_month: `${period}-01` });
    setBusy(false);
    if (e) return setError("Could not reach the server. Try again.");
    const r = data as { result: string; bills?: number };
    if (r.result !== "ok") return setError(ERRORS[r.result] ?? "Bills were not generated.");
    notify("success", r.bills ? `${r.bills} bills issued. Customers who receive SMS are told.` : `No new bills: every customer with readings already has a bill for ${month(`${period}-01`)}.`);
    onClose();
  }
  return (
    <Dialog open={open} onClose={onClose} title="Generate bills" description="Each customer's use is read from their meter for the month and charged at the tariff. A customer is never billed twice for the same month.">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void run(); }}>
        {sites.length > 1 && (
          <label className="block text-sm font-medium">Water system
            <select className={field} value={site} onChange={(e) => setSite(e.target.value)}>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </label>
        )}
        <label className="block text-sm font-medium">Month<input className={field} type="month" value={period} max={lastMonth().slice(0, 7)} onChange={(e) => setPeriod(e.target.value)} required /></label>
        {error && <p className="text-sm font-medium text-crit" role="alert">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="dark" loading={busy}><ReceiptText className="size-4" aria-hidden />Generate bills</Button>
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </Dialog>
  );
}

export function TariffForm({ sites, tariffs, defaultSite, onDone }: { sites: ScopeSite[]; tariffs: Tariff[]; defaultSite: string; onDone: () => void }) {
  const { notify } = useToast();
  const [site, setSite] = useState(defaultSite);
  const current = tariffs.find((t) => t.site_id === site);
  const [price, setPrice] = useState(String(current?.price_per_m3 ?? 100));
  const [fixed, setFixed] = useState(String(current?.fixed_charge ?? 0));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reauth, setReauth] = useState(false);
  async function save() {
    setBusy(true);
    setError(null);
    const { data, error: e } = await getSupabase()!.rpc("tariff_set", { p_site: site, p_price: Number(price), p_fixed: Number(fixed || 0) });
    setBusy(false);
    if (e) return setError("Could not reach the server. Try again.");
    if (data === "reauth_required") return setReauth(true);
    if (data !== "ok") return setError(ERRORS[String(data)] ?? "The tariff was not saved.");
    notify("success", "Tariff saved. It applies to bills issued from now on.");
    onDone();
  }
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {sites.length > 1 && (
        <label className="block text-sm font-medium">Water system
          <select className={field} value={site} onChange={(e) => setSite(e.target.value)}>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        </label>
      )}
      <label className="block text-sm font-medium">Price per m³ (KSh)<input className={field} type="number" min="1" max="10000" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} required /></label>
      <label className="block text-sm font-medium">Fixed charge a month (KSh)<input className={field} type="number" min="0" max="100000" step="0.01" value={fixed} onChange={(e) => setFixed(e.target.value)} /></label>
      <p className="text-xs text-ink-muted">A new tariff applies to bills issued after it is saved; issued bills keep their price. The change is recorded in the audit log.</p>
      {error && <p className="text-sm font-medium text-crit" role="alert">{error}</p>}
      <Button type="submit" variant="dark" loading={busy}>Save tariff</Button>
      <ConfirmIdentity open={reauth} onClose={() => setReauth(false)} onConfirmed={() => { setReauth(false); void save(); }} />
    </form>
  );
}

