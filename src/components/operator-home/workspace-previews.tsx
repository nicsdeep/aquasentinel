"use client";

import { Droplets, Gauge, MessageSquareText, ReceiptText, Smartphone } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { communityMessage } from "@/lib/auth/workspace-preview";
import { BILL_STATUS, kes, m3, METHOD, month, USAGE_STATUS, type BillStatus, type PaymentMethod, type UsageStatus } from "@/lib/billing/format";
import { must, useLive } from "@/lib/comms/use-live";
import { getSupabase } from "@/lib/supabase/client";
import type { SiteData } from "@/lib/data/site-data";
import { formatAge, secondsSince } from "@/lib/format";
import { statusPhrase } from "@/lib/greeting";
import { TONE_CLASSES } from "@/lib/status";
import { cn } from "@/lib/cn";

/**
 * Previews for the two workspaces that have no signed-in role yet (Switch Workspace, platform administrator only).
 * They show the demonstration site's status and, for the customer, one demonstration customer's meter, bill and
 * payments: records the administrator can already read. Read-only; nothing is invented.
 */

function StatusCard({ data, now }: { data: SiteData; now: number }) {
  const p = statusPhrase(data.site.status);
  return (
    <section className="flex items-start gap-4 rounded-3xl border border-line bg-surface p-5 shadow-card md:p-6">
      <span className={cn("grid size-12 shrink-0 place-items-center rounded-2xl", TONE_CLASSES[p.tone])}>
        <Droplets className="size-6" aria-hidden />
      </span>
      <div>
        <h2 className="text-lg font-semibold text-ink">{p.text}</h2>
        <p className="text-sm text-ink-muted">
          {data.site.name} · Updated {formatAge(secondsSince(data.site.last_reading_at, now))}
        </p>
      </div>
    </section>
  );
}

export function CustomerPreview({ data, now }: { data: SiteData; now: number }) {
  const msg = communityMessage(data.site.status, data.site.name);
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="font-serif text-[clamp(38px,5vw,64px)] leading-[1.02] tracking-[-0.02em] text-ink">Your water</h1>
        <p className="mt-3 text-[15px] text-ink-muted">What a registered household or farm sees after signing in.</p>
      </div>
      <StatusCard data={data} now={now} />
      <section className="rounded-3xl border border-line bg-surface p-5 shadow-card md:p-6">
        <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
          <MessageSquareText className="size-5 text-ink-subtle" aria-hidden /> Service notice
        </h2>
        <p className="mt-2 text-[15px] text-ink">{msg.en}</p>
      </section>
      <CustomerAccount siteId={data.site.site_id} />
    </div>
  );
}

interface Account {
  meter: { serial: string; customer: string; account_no: string; zone: string; today_m3: number; avg_daily_m3: number; usage_status: UsageStatus } | null;
  bill: { number: string; period_start: string; usage_m3: number; amount_kes: number; paid_kes: number; status: BillStatus; due_on: string } | null;
  payments: { amount_kes: number; method: PaymentMethod; receipt_no: string | null; confirmed_at: string | null }[];
}

/**
 * What a registered customer sees about their own account, shown with one demonstration customer of the simulated
 * site (records the administrator can already read). Read-only, like every preview.
 */
function CustomerAccount({ siteId }: { siteId: string }) {
  const { data } = useLive<Account>(siteId, ["meter_readings", "bills", "payments"], async () => {
    const db = getSupabase()!;
    // Only demonstration customers are ever shown in a preview, never a real person's account.
    const site = must(await db.from("sites").select("is_simulated").eq("id", siteId).maybeSingle()) as { is_simulated: boolean } | null;
    if (!site?.is_simulated) return { meter: null, bill: null, payments: [] };
    const meter = must(await db.from("meter_status").select("serial, customer, account_no, zone, today_m3, avg_daily_m3, usage_status, customer_id")
      .eq("site_id", siteId).not("customer_id", "is", null).order("account_no").limit(1).maybeSingle()) as (Account["meter"] & { customer_id: string }) | null;
    if (!meter) return { meter: null, bill: null, payments: [] };
    const [bill, payments] = await Promise.all([
      db.from("bills").select("number, period_start, usage_m3, amount_kes, paid_kes, status, due_on").eq("customer_id", meter.customer_id)
        .order("period_start", { ascending: false }).limit(1).maybeSingle(),
      db.from("payments").select("amount_kes, method, receipt_no, confirmed_at").eq("customer_id", meter.customer_id).eq("status", "confirmed")
        .order("confirmed_at", { ascending: false }).limit(3),
    ]);
    return { meter, bill: must(bill) as Account["bill"], payments: must(payments) as Account["payments"] };
  }, siteId);
  if (!data) return null;
  if (!data.meter) return (
    <section className="rounded-3xl border border-dashed border-line bg-surface-muted p-5 md:p-6">
      <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
        <ReceiptText className="size-5 text-ink-subtle" aria-hidden /> Meter readings and bills
      </h2>
      <p className="mt-2 text-sm text-ink-muted">A customer&apos;s own meter, bills and receipts appear here.</p>
    </section>
  );
  const { meter, bill, payments } = data;
  const usage = USAGE_STATUS[meter.usage_status];
  const balance = bill ? Number(bill.amount_kes) - Number(bill.paid_kes) : 0;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <section className="rounded-3xl border border-line bg-surface p-5 shadow-card md:p-6">
        <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
          <Gauge className="size-5 text-ink-subtle" aria-hidden /> Your meter
        </h2>
        <p className="mt-1 text-sm text-ink-muted">{meter.customer} · {meter.account_no} · {meter.serial} · {meter.zone}</p>
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-ink-muted">Used today</dt><dd className="text-lg font-semibold tabular-nums text-ink">{m3(meter.today_m3)}</dd></div>
          <div><dt className="text-ink-muted">Daily average (7 days)</dt><dd className="text-lg font-semibold tabular-nums text-ink">{m3(meter.avg_daily_m3)}</dd></div>
        </dl>
        <p className="mt-3"><Badge tone={usage.tone}>{usage.label}</Badge></p>
      </section>
      <section className="rounded-3xl border border-line bg-surface p-5 shadow-card md:p-6">
        <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
          <ReceiptText className="size-5 text-ink-subtle" aria-hidden /> Your bill
        </h2>
        {bill ? (
          <>
            <p className="mt-1 text-sm text-ink-muted">{bill.number} · {month(bill.period_start)} · {m3(bill.usage_m3)}</p>
            <p className="mt-3 text-2xl font-semibold tabular-nums text-ink">{kes(bill.amount_kes)}</p>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-muted">
              <Badge tone={BILL_STATUS[bill.status].tone}>{BILL_STATUS[bill.status].label}</Badge>
              {balance > 0 ? `Balance ${kes(balance)} · due ${new Date(bill.due_on).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : "Nothing to pay"}
            </p>
          </>
        ) : <p className="mt-2 text-sm text-ink-muted">No bill yet.</p>}
        {payments.length > 0 && (
          <ul className="mt-4 space-y-1 border-t border-line pt-3 text-sm">
            {payments.map((pay) => (
              <li key={pay.receipt_no ?? pay.confirmed_at} className="flex justify-between gap-3">
                <span className="text-ink-muted">{METHOD[pay.method]} · {pay.receipt_no}</span>
                <span className="tabular-nums text-ink">{kes(pay.amount_kes)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function CommunityPreview({ data }: { data: SiteData }) {
  const msg = communityMessage(data.site.status, data.site.name);
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="font-serif text-[clamp(38px,5vw,64px)] leading-[1.02] tracking-[-0.02em] text-ink">Community access</h1>
        <p className="mt-3 text-[15px] text-ink-muted">
          No account or smartphone needed: water status reaches everyone by SMS on any phone and on the community noticeboard.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-3xl border border-line bg-surface p-5 shadow-card md:p-6">
          <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
            <Smartphone className="size-5 text-ink-subtle" aria-hidden /> SMS on a basic phone
          </h2>
          <div className="mt-4 space-y-2">
            {[msg.en, msg.sw].map((text) => (
              <p key={text} className="max-w-[18rem] rounded-2xl rounded-bl-md bg-surface-muted px-4 py-3 text-sm text-ink">{text}</p>
            ))}
          </div>
        </section>
        <section className="rounded-3xl border border-line bg-surface p-5 shadow-card md:p-6">
          <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
            <MessageSquareText className="size-5 text-ink-subtle" aria-hidden /> Community noticeboard
          </h2>
          <div className="mt-4 rounded-2xl border border-line p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">Water notice · Tangazo la maji</p>
            <p className="mt-2 text-[15px] font-medium text-ink">{msg.en}</p>
            <p className="mt-1 text-[15px] text-ink-muted">{msg.sw}</p>
          </div>
        </section>
      </div>
    </div>
  );
}
