"use client";

import { useState } from "react";
import Link from "next/link";
import { CircleCheck, Download, Droplets, Gauge, History, Power, PowerOff, ReceiptText, TriangleAlert, Warehouse } from "lucide-react";
import { Panel } from "@/components/admin-dashboard/sections";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { BILL_STATUS, kes, m3, METHOD, month, USAGE_STATUS } from "@/lib/billing/format";
import { must, useLive } from "@/lib/comms/use-live";
import { controllerWord, farmerReportPdf, pumpEventTitle, reportFileName, TANK_FULL, TANK_RESTART, usageTotal, type FarmerHomeData } from "@/lib/farmer/report";
import { formatSiteTime } from "@/lib/format";
import { statusPhrase } from "@/lib/greeting";
import { TONE_CLASSES } from "@/lib/status";
import { getSupabase } from "@/lib/supabase/client";
import { cn } from "@/lib/cn";

const LIVE = ["readings", "meter_readings", "bills", "payments", "notifications"];

/**
 * A farmer's or household's own dashboard (owner's request, 17 Dec 2026): their water system's status, the tank and
 * the pump, what happened (automatic stops when the tank is full, service interruptions), their meter, bill and
 * payments, and a PDF report. One read (`farmer_home`), live through Realtime; read-only.
 * `customerId` previews one customer (View as, providers only); null shows the signed-in customer's own account.
 */
export function FarmerHome({ customerId, preview }: { customerId: string | null; preview: boolean }) {
  const { notify } = useToast();
  const [busy, setBusy] = useState(false);
  const { data, failed } = useLive<FarmerHomeData | null>(null, LIVE, async () => {
    const db = getSupabase()!;
    let id = customerId;
    if (preview && !id) {
      // View as a farmer without choosing one: the first demonstration farm the administrator may see.
      const rows = must(await db.rpc("farmer_choices", { p_site: null })) as { id: string }[];
      id = rows[0]?.id ?? null;
      if (!id) return { customer: null };
    }
    return must(await db.rpc("farmer_home", { p_customer: id, p_days: 30 })) as FarmerHomeData | null;
  }, `${customerId ?? ""}-${preview}`);

  if (failed && !data) return <p className="rounded-2xl border border-crit/30 bg-crit-soft px-4 py-3 text-sm text-crit">Could not load your water information. Check your connection; it retries on its own.</p>;
  if (!data) return <div className="mx-auto h-64 max-w-5xl animate-pulse rounded-3xl bg-surface-muted" aria-label="Loading" />;
  if (!data.customer || !data.site) {
    return (
      <div className="mx-auto max-w-2xl rounded-3xl border border-line bg-surface p-6 text-center shadow-card">
        <h1 className="text-lg font-semibold text-ink">No water account linked yet</h1>
        <p className="mt-2 text-sm text-ink-muted">Ask your water committee or water company to link your account to your meter.</p>
      </div>
    );
  }

  const { customer, site } = data;
  const tz = site.timezone;
  const tank = data.latest?.tank_level?.value;
  const pumpOn = data.latest?.pump_running ? data.latest.pump_running.value === 1 : null;
  const phrase = statusPhrase(site.status);
  const events = data.pump_events ?? [];
  const service = data.service_events ?? [];
  const balance = data.bill ? Number(data.bill.amount_kes) - Number(data.bill.paid_kes) : 0;
  const lastAuto = events.find((e) => e.origin === "automatic");

  function download() {
    setBusy(true);
    try {
      const bytes = farmerReportPdf(data!);
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = reportFileName(data!);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      notify("success", "Report downloaded (PDF).");
    } catch {
      notify("error", "Could not create the report. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-serif text-[clamp(34px,5vw,56px)] leading-[1.02] tracking-[-0.02em] text-ink">Your water</h1>
          <p className="mt-2 text-[15px] text-ink-muted">{customer.name} · {customer.account_no} · {customer.zone} · {site.name}</p>
        </div>
        <Button variant="primary" onClick={download} loading={busy}>
          <Download className="size-4" aria-hidden /> Download report (PDF)
        </Button>
      </div>

      <section className="flex items-start gap-4 rounded-3xl border border-line bg-surface p-5 shadow-card md:p-6">
        <span className={cn("grid size-12 shrink-0 place-items-center rounded-2xl", TONE_CLASSES[phrase.tone])}>
          <Droplets className="size-6" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-ink">{phrase.text}</h2>
          <p className="text-sm text-ink-muted">
            {lastAuto && lastAuto.action === "stop_pump" && pumpOn === false
              ? `The tank filled, so the pump stopped automatically at ${formatSiteTime(lastAuto.confirmed_at, tz)}. Water still flows from the tank.`
              : site.auto_pump_control
                ? `Automatic pump control is on: the pump stops when the tank is ${TANK_FULL}% full and restarts at ${TANK_RESTART}%.`
                : "You are told here and by SMS when the water service changes."}
          </p>
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile icon={Warehouse} label="Tank" value={tank != null ? `${Math.round(tank)}%` : "No reading"}
          sub={tank != null && tank >= TANK_FULL ? "Full" : undefined} tone={tank != null && tank < 30 ? "warn" : "info"} />
        <Tile icon={pumpOn ? Power : PowerOff} label="Pump" value={pumpOn == null ? "No reading" : pumpOn ? "Running" : "Stopped"}
          sub={data.latest?.pump_running ? `Updated ${formatSiteTime(data.latest.pump_running.at, tz)}` : undefined} tone={pumpOn ? "ok" : "info"} />
        <Tile icon={Gauge} label="Used today" value={data.meter ? m3(data.meter.today_m3) : "No meter"}
          sub={data.meter ? `Daily average ${m3(data.meter.avg_daily_m3)}` : undefined} tone="info" />
        <Tile icon={Droplets} label="Last 30 days" value={data.meter ? m3(usageTotal(data.usage)) : "No meter"}
          sub={data.meter ? <Badge tone={USAGE_STATUS[data.meter.usage_status].tone}>{USAGE_STATUS[data.meter.usage_status].label}</Badge> : undefined} tone="info" />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel title="What happened" icon={History}>
          {events.length + service.length === 0 ? (
            <p className="mt-3 text-sm text-ink-muted">Nothing to report in the last 30 days.</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {events.slice(0, 6).map((e) => (
                <li key={e.confirmed_at + e.action} className="flex gap-3 text-sm">
                  {e.action === "stop_pump" ? <PowerOff className="mt-0.5 size-[18px] shrink-0 text-accent" aria-hidden /> : <Power className="mt-0.5 size-[18px] shrink-0 text-ok" aria-hidden />}
                  <span className="min-w-0">
                    <span className="block font-medium text-ink">{pumpEventTitle(e)}</span>
                    <span className="block text-xs text-ink-muted">{formatSiteTime(e.confirmed_at, tz)} · {e.reason} Confirmed by the {controllerWord(e).toLowerCase()}.</span>
                  </span>
                </li>
              ))}
              {service.slice(0, 4).map((s) => (
                <li key={s.reference} className="flex gap-3 text-sm">
                  {s.recovered_at || s.closed_at ? <CircleCheck className="mt-0.5 size-[18px] shrink-0 text-ok" aria-hidden /> : <TriangleAlert className="mt-0.5 size-[18px] shrink-0 text-warn" aria-hidden />}
                  <span className="min-w-0">
                    <span className="block font-medium text-ink">{s.title}</span>
                    <span className="block text-xs text-ink-muted">
                      {s.reference} · reported {formatSiteTime(s.detected_at, tz)}{s.recovered_at ? ` · water restored ${formatSiteTime(s.recovered_at, tz)}` : " · the repair team is on it"}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Your bill" icon={ReceiptText}>
          {data.bill ? (
            <>
              <p className="mt-1 text-sm text-ink-muted">{data.bill.number} · {month(data.bill.period_start)} · {m3(data.bill.usage_m3)}</p>
              <p className="mt-3 text-2xl font-semibold tabular-nums text-ink">{kes(data.bill.amount_kes)}</p>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-muted">
                <Badge tone={BILL_STATUS[data.bill.status].tone}>{BILL_STATUS[data.bill.status].label}</Badge>
                {balance > 0 ? `Balance ${kes(balance)} · due ${new Date(data.bill.due_on).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : "Nothing to pay"}
              </p>
            </>
          ) : <p className="mt-2 text-sm text-ink-muted">No bill yet.</p>}
          {(data.payments ?? []).length > 0 && (
            <ul className="mt-4 space-y-1 border-t border-line pt-3 text-sm">
              {data.payments!.slice(0, 3).map((p) => (
                <li key={p.receipt_no ?? p.confirmed_at} className="flex justify-between gap-3">
                  <span className="text-ink-muted">{METHOD[p.method]} · {p.receipt_no}</span>
                  <span className="tabular-nums text-ink">{kes(p.amount_kes)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <p className="text-xs text-ink-subtle">
        {site.is_simulated ? "This water system is a demonstration: its readings, pump controller and payments are simulated. " : ""}
        {preview ? "Preview: this is what the customer sees. " : ""}
        <Link href="/legal" className="font-semibold text-accent hover:underline">Trust &amp; legal</Link>
      </p>
    </div>
  );
}

function Tile({ icon: Icon, label, value, sub, tone }: { icon: typeof Droplets; label: string; value: string; sub?: React.ReactNode; tone: "ok" | "warn" | "info" }) {
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-3xl border border-line bg-surface p-4 shadow-card">
      <span className={cn("grid size-11 shrink-0 place-items-center rounded-2xl", TONE_CLASSES[tone])}>
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block text-sm text-ink-muted">{label}</span>
        <span className="block text-xl font-semibold tabular-nums text-ink">{value}</span>
        {sub && <span className="block text-xs text-ink-subtle">{sub}</span>}
      </span>
    </div>
  );
}
