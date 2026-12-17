"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import {
  Activity, Bell, ChevronDown, ChevronRight, CircleCheck, Download, Droplets, Gauge, History, MapPin, MessageCircle, Power,
  PowerOff, ReceiptText, ShieldCheck, Sun, TrendingUp, TriangleAlert, Warehouse, Waves, Wrench,
} from "lucide-react";
import { PumpRequest } from "@/components/incidents/pump-request";
import { InfrastructureMap, placeName } from "@/components/map/infrastructure-map";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import type { PreviewCustomer } from "@/lib/auth/workspace-preview";
import { BILL_STATUS, kes, m3, METHOD, month } from "@/lib/billing/format";
import { must, useLive } from "@/lib/comms/use-live";
import { controllerWord, farmerReportPdf, pumpEventTitle, reportFileName, TANK_FULL, TANK_RESTART, usageTotal, type FarmerHomeData } from "@/lib/farmer/report";
import { formatSiteTime } from "@/lib/format";
import { greeting } from "@/lib/greeting";
import { TONE_CLASSES, type Tone } from "@/lib/status";
import { getSupabase } from "@/lib/supabase/client";
import { cn } from "@/lib/cn";

const LIVE = ["readings", "meter_readings", "bills", "payments", "notifications", "control_requests", "incidents"];
const card = "min-w-0 rounded-3xl border border-line bg-surface p-4 shadow-card md:p-5";

/**
 * A farmer's own dashboard, to the owner's mockup (18 Dec 2026): greeting and status, five live tiles (flow, tank,
 * pump, pipeline, solar), their water system as a schematic and on the map, alerts and updates, today's water,
 * Quick actions (pump stop/start requests and the PDF report) and collapsible records. One read
 * (`farmer_dashboard`), live through Realtime. Only recorded facts are shown: no weather, photo or invented split.
 * `target` previews one farmer or customer (View as, providers only); null shows the signed-in person's own.
 */
export function FarmerHome({ target, preview }: { target: PreviewCustomer | null; preview: boolean }) {
  const { notify } = useToast();
  const [busy, setBusy] = useState(false);
  const { data, failed, reload } = useLive<FarmerHomeData | null>(null, LIVE, async () => {
    const db = getSupabase()!;
    let t = target;
    if (preview && !t) {
      // View as a farmer without choosing one: the first farmer or farm the administrator may see.
      const rows = must(await db.rpc("farmer_people", { p_site: null })) as { customer_id: string | null; profile_id: string | null; name: string }[];
      const r = rows[0];
      if (!r) return { customer: null };
      t = { id: (r.customer_id ?? r.profile_id)!, name: r.name, member: !r.customer_id };
    }
    const args = t?.member ? { p_profile: t.id } : { p_customer: t?.id ?? null };
    return must(await db.rpc("farmer_dashboard", { ...args, p_days: 30 })) as FarmerHomeData | null;
  }, `${target?.id ?? ""}-${target?.member ? "m" : "c"}-${preview}`);

  if (failed && !data) return <p className="rounded-2xl border border-crit/30 bg-crit-soft px-4 py-3 text-sm text-crit">Could not load your water information. Check your connection; it retries on its own.</p>;
  if (!data) return <div className="mx-auto h-64 max-w-6xl animate-pulse rounded-3xl bg-surface-muted" aria-label="Loading" />;
  if (!data.site) {
    return (
      <div className="mx-auto max-w-2xl rounded-3xl border border-line bg-surface p-6 text-center shadow-card">
        <h1 className="text-lg font-semibold text-ink">No water system linked yet</h1>
        <p className="mt-2 text-sm text-ink-muted">Ask your water committee or water company to link your account to your farm&apos;s water system.</p>
      </div>
    );
  }

  const { site, customer } = data;
  const tz = site.timezone;
  const name = data.farmer?.name || customer?.name || "Farmer";
  const first = name.trim().split(/\s+/)[0];
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
  const L = data.latest ?? {};
  const tank = L.tank_level?.value;
  const pumpOn = L.pump_running ? L.pump_running.value === 1 : null;
  const flow = L.flow_rate?.value;
  const solar = L.solar_power?.value;
  const leak = data.leak ?? null;
  const events = data.pump_events ?? [];
  const service = data.service_events ?? [];
  const openService = service.filter((s) => !s.recovered_at && !s.closed_at);
  const otherOpen = openService.filter((s) => s.reference !== leak?.reference);
  const pumpFault = otherOpen.some((s) => /pump/i.test(s.title));
  const issues = (leak ? 1 : 0) + otherOpen.length + (site.status === "offline" ? 1 : 0);
  const lastAuto = events.find((e) => e.origin === "automatic");
  const canControl = !preview && !!data.can_control;
  const balance = data.bill ? Number(data.bill.amount_kes) - Number(data.bill.paid_kes) : 0;
  const now = new Date();
  const dateText = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(now);
  const timeText = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(now);

  const sentence = site.status === "offline" ? "Your farm water system is not reporting right now."
    : leak ? "A leak is suspected on your pipeline. The water team has been alerted."
      : pumpOn ? "Your farm water system is pumping water to the tank."
        : lastAuto && lastAuto.action === "stop_pump" && pumpOn === false ? "Your tank is full, so the pump stopped automatically."
          : pumpOn === false ? "The pump is stopped. Water still flows from the tank."
            : "Your farm water system is waiting for its first readings.";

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
    <div className="mx-auto max-w-6xl space-y-4">
      {/* Greeting */}
      <section className={cn(card, "flex flex-wrap items-center gap-4")}>
        <span className="grid size-14 shrink-0 place-items-center rounded-full bg-as-navy text-lg font-semibold text-white" aria-hidden>{initials}</span>
        <div className="min-w-0 flex-1 basis-56">
          <h1 className="text-xl font-semibold text-ink md:text-2xl">{greeting(tz)}, {first}</h1>
          <p className="mt-0.5 text-sm text-ink-muted">{sentence}</p>
          <p className="mt-1 flex items-center gap-1 text-sm text-ink-muted">
            <MapPin className="size-4 shrink-0 text-accent" aria-hidden />
            <span className="min-w-0 truncate">{site.location ? `${placeName(site.location)} · ` : ""}{customer ? `${customer.name} · ` : ""}{site.name}</span>
          </p>
        </div>
        <div className="text-sm text-ink-muted sm:text-right">
          <span className="block">{dateText}</span>
          <span className="block text-lg font-semibold tabular-nums text-ink">{timeText}</span>
        </div>
      </section>

      {/* Five live tiles */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Tile icon={Waves} label="Water flow" value={flow == null ? "No reading" : flow > 0 ? "Flowing" : "Stopped"}
          sub={flow != null ? `${flow.toFixed(1)} m³/h` : undefined} tone={flow ? "ok" : "info"} />
        <Tile icon={Warehouse} label="Tank level" value={tank != null ? `${Math.round(tank)}%` : "No reading"}
          sub={tank == null ? undefined : tank >= TANK_FULL ? "Full" : tank < 30 ? "Low" : "Good"} tone={tank != null && tank < 30 ? "warn" : "info"}
          bar={tank ?? undefined} />
        <Tile icon={pumpOn ? Power : PowerOff} label="Pump" value={pumpOn == null ? "No reading" : pumpOn ? "Running" : "Stopped"}
          sub={L.pump_running ? `Updated ${formatSiteTime(L.pump_running.at, tz)}` : undefined} tone={pumpOn ? "ok" : "info"} />
        <Tile icon={ShieldCheck} label="Pipeline" value={leak ? "Leak suspected" : "Normal"}
          sub={leak ? <Link href={`/alerts/${leak.reference.toLowerCase()}`} className="font-semibold text-crit hover:underline">{leak.reference}</Link> : "No leak detected"}
          tone={leak ? "crit" : "ok"} />
        <Tile icon={Sun} label="Solar power" value={solar == null ? "No reading" : `${solar.toFixed(1)} kW`}
          sub={solar == null ? undefined : solar > 0 ? "Generating" : "Not generating"} tone={solar ? "ok" : "info"} className="col-span-2 sm:col-span-1" />
      </div>

      {/* System, map, alerts */}
      <div className="grid gap-4 lg:grid-cols-3">
        <section id="my-water-system" aria-labelledby="fh-system" className={cn(card, "scroll-mt-24")}>
          <Heading id="fh-system" icon={Droplets} title="My water system" badge={<Badge tone={site.status === "offline" ? "off" : "ok"}>{site.status === "offline" ? "Not reporting" : "Live"}</Badge>} />
          <ol className="mt-4 space-y-3">
            <Stage icon={Waves} title="Water source" text="River intake" tone="info" />
            <Stage icon={pumpOn ? Power : PowerOff} title="Pump" text={pumpOn == null ? "No reading" : pumpOn ? `Running${flow ? ` · ${flow.toFixed(1)} m³/h` : ""}` : "Stopped"} tone={pumpOn ? "ok" : "off"} />
            <Stage icon={Warehouse} title="Storage tank" text={tank != null ? `${Math.round(tank)}% full` : "No reading"} tone={tank != null && tank < 30 ? "warn" : "info"} />
            <Stage icon={Gauge} title="Your farm" text={data.meter ? `Meter ${data.meter.serial} · ${m3(data.meter.today_m3)} today` : "No meter linked"} tone="info" last />
          </ol>
          {site.auto_pump_control && (
            <p className="mt-3 text-xs text-ink-subtle">Automatic pump control: the pump stops at {TANK_FULL}% and restarts at {TANK_RESTART}%.</p>
          )}
        </section>

        <section aria-label="Farm map" className={cn(card, "p-2 md:p-2")}>
          {site.latitude != null && site.longitude != null ? (
            <InfrastructureMap siteIds={[site.id]} className="h-72 lg:h-full lg:min-h-80" label={`${site.name} map`}
              place={{ name: placeName(site.location ?? site.name), lat: site.latitude, lng: site.longitude }} />
          ) : (
            <div className="grid h-full min-h-48 place-items-center p-4 text-center text-sm text-ink-muted">No location recorded for this water system yet.</div>
          )}
        </section>

        <section id="alerts" aria-labelledby="fh-alerts" className={cn(card, "scroll-mt-24")}>
          <Heading id="fh-alerts" icon={Bell} title="Alerts & updates" />
          <ul className="mt-3 space-y-2">
            {!leak && otherOpen.length === 0 && site.status !== "offline" && (
              <Update icon={CircleCheck} tone="ok" title="System normal" text="All parts of your water system are reporting normally." />
            )}
            {site.status === "offline" && <Update icon={TriangleAlert} tone="warn" title="Not reporting" text={`Last reading ${site.last_reading_at ? formatSiteTime(site.last_reading_at, tz) : "none yet"}.`} />}
            {leak && (
              <Update icon={TriangleAlert} tone="crit" title="Pipeline leak suspected" text={`${leak.reference} · detected ${formatSiteTime(leak.detected_at, tz)}`}
                href={`/alerts/${leak.reference.toLowerCase()}`} />
            )}
            {otherOpen.slice(0, 2).map((s) => (
              <Update key={s.reference} icon={TriangleAlert} tone="warn" title={s.title} text={`${s.reference} · the repair team is on it`} href={`/alerts/${s.reference.toLowerCase()}`} />
            ))}
            {lastAuto && (
              <Update icon={lastAuto.action === "stop_pump" ? PowerOff : Power} tone="info" title={pumpEventTitle(lastAuto)} text={formatSiteTime(lastAuto.confirmed_at, tz)} />
            )}
            {data.maintenance && (
              <Update icon={Wrench} tone="info" title="Maintenance due" text={`${data.maintenance.title} · ${new Date(data.maintenance.due_on).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`} />
            )}
          </ul>
        </section>
      </div>

      {/* Today's water and Quick actions */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section id="water-usage" aria-labelledby="fh-usage" className={cn(card, "scroll-mt-24")}>
          <Heading id="fh-usage" icon={Activity} title="Water overview (today)" />
          <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Figure label="Water pumped" value={data.today ? m3(data.today.pumped_m3) : "No reading"} sub="Water system" />
            <Figure label="Your use today" value={data.meter ? m3(data.meter.today_m3) : "No meter"} sub={data.meter ? `Average ${m3(data.meter.avg_daily_m3)} a day` : "Ask to link your meter"} />
            <Figure label="Last 30 days" value={data.meter ? m3(usageTotal(data.usage)) : "No meter"} sub="Your meter" />
            <Figure label="Balance in tank" value={tank != null ? `${Math.round(tank)}%` : "No reading"} sub="Of capacity" />
          </div>
        </section>

        <section id="reports" aria-labelledby="fh-actions" className={cn(card, "scroll-mt-24")}>
          <Heading id="fh-actions" icon={Gauge} title="Quick actions" />
          <div className="mt-3 space-y-2">
            {canControl && (["stop_pump", "start_pump"] as const).map((a) => (
              <PumpRequest key={a} siteId={site.id} incidentId={null} pumpOn={pumpOn} waiting={!!data.waiting} blocked={null} onDone={reload} fixedAction={a}
                trigger={({ open, disabled, why, label }) => (
                  <ActionRow onClick={open} disabled={disabled} why={why} icon={a === "stop_pump" ? PowerOff : Power}
                    title={label} text={why ?? (a === "stop_pump" ? "Ask the local controller to stop the pump" : "Ask the local controller to start the pump")}
                    tone={a === "stop_pump" ? "crit" : "ok"} />
                )} />
            ))}
            <Button variant="primary" className="w-full justify-center" onClick={download} loading={busy}>
              <Download className="size-4" aria-hidden /> Generate report (PDF)
            </Button>
            {canControl && <p className="text-xs text-ink-subtle">A pump request counts only when the local controller confirms it.</p>}
          </div>
        </section>
      </div>

      {/* Records */}
      <Collapsible icon={TrendingUp} title="Tank level trend (24 hours)">
        <TankTrend points={data.trend ?? []} tz={tz} />
      </Collapsible>

      <Collapsible icon={History} title="System activity & records">
        {events.length + service.length === 0 ? (
          <p className="text-sm text-ink-muted">Nothing to report in the last 30 days.</p>
        ) : (
          <ul className="space-y-3">
            {events.slice(0, 8).map((e) => (
              <li key={e.confirmed_at + e.action} className="flex gap-3 text-sm">
                {e.action === "stop_pump" ? <PowerOff className="mt-0.5 size-[18px] shrink-0 text-accent" aria-hidden /> : <Power className="mt-0.5 size-[18px] shrink-0 text-ok" aria-hidden />}
                <span className="min-w-0">
                  <span className="block font-medium text-ink">{pumpEventTitle(e)}</span>
                  <span className="block text-xs text-ink-muted">{formatSiteTime(e.confirmed_at, tz)} · {e.reason} Confirmed by the {controllerWord(e).toLowerCase()}.</span>
                </span>
              </li>
            ))}
            {service.slice(0, 6).map((s) => (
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
      </Collapsible>

      {customer && (
        <Collapsible icon={ReceiptText} title="Your bill & payments">
          {data.bill ? (
            <>
              <p className="text-sm text-ink-muted">{data.bill.number} · {month(data.bill.period_start)} · {m3(data.bill.usage_m3)}</p>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-ink">{kes(data.bill.amount_kes)}</p>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-muted">
                <Badge tone={BILL_STATUS[data.bill.status].tone}>{BILL_STATUS[data.bill.status].label}</Badge>
                {balance > 0 ? `Balance ${kes(balance)} · due ${new Date(data.bill.due_on).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : "Nothing to pay"}
              </p>
            </>
          ) : <p className="text-sm text-ink-muted">No bill yet.</p>}
          {(data.payments ?? []).length > 0 && (
            <ul className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
              {data.payments!.slice(0, 4).map((p) => (
                <li key={p.receipt_no ?? p.confirmed_at} className="flex justify-between gap-3">
                  <span className="min-w-0 truncate text-ink-muted">{METHOD[p.method]} · {p.receipt_no}</span>
                  <span className="tabular-nums text-ink">{kes(p.amount_kes)}</span>
                </li>
              ))}
            </ul>
          )}
        </Collapsible>
      )}

      <Collapsible id="messages" icon={MessageCircle} title="Messages (SMS)">
        {(data.messages ?? []).length === 0 ? (
          <p className="text-sm text-ink-muted">No messages in the last 30 days.</p>
        ) : (
          <ul className="space-y-2">
            {data.messages!.slice(0, 8).map((m) => (
              <li key={m.at + m.title} className="flex gap-3 text-sm">
                <MessageCircle className="mt-0.5 size-[18px] shrink-0 text-accent" aria-hidden />
                <span className="min-w-0">
                  <span className="block font-medium text-ink">{m.title}</span>
                  <span className="block text-xs text-ink-muted">{formatSiteTime(m.at, tz)} · {(m.channels ?? []).map((c) => (c === "sms" ? "SMS" : c === "push" ? "Phone" : "In the app")).join(", ")}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Collapsible>

      <Collapsible icon={Wrench} title="Infrastructure health" badge={issues > 0 ? <Badge tone="warn">{issues} {issues === 1 ? "issue" : "issues"}</Badge> : <Badge tone="ok">No issues</Badge>}>
        <ul className="space-y-2 text-sm">
          <Health label="Pump" ok={pumpOn != null && !pumpFault} text={pumpOn == null ? "No reading" : pumpFault ? "Fault reported" : "Working"} />
          <Health label="Pipeline" ok={!leak} text={leak ? `Leak suspected (${leak.reference})` : "No leak detected"} />
          <Health label="Storage tank" ok={tank != null} text={tank != null ? `${Math.round(tank)}% full` : "No reading"} />
          <Health label="Solar power" ok={solar != null} text={solar != null ? `${solar.toFixed(1)} kW` : "No reading"} />
          <Health label="Monitoring" ok={site.status !== "offline"} text={site.status === "offline" ? "Not reporting" : `Last reading ${site.last_reading_at ? formatSiteTime(site.last_reading_at, tz) : "none yet"}`} />
        </ul>
      </Collapsible>

      <p className="text-xs text-ink-subtle">
        {site.is_simulated ? "This water system is a demonstration: its readings, pump controller and payments are simulated. " : ""}
        {preview ? "Preview: this is what the farmer sees. " : ""}
        <Link href="/legal" className="font-semibold text-accent hover:underline">Trust &amp; legal</Link>
      </p>
    </div>
  );
}

type Icon = typeof Droplets;

function Heading({ id, icon: I, title, badge }: { id: string; icon: Icon; title: string; badge?: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <I className="size-5 shrink-0 text-accent" aria-hidden />
      <h2 id={id} className="min-w-0 flex-1 truncate text-base font-semibold text-ink">{title}</h2>
      {badge}
    </div>
  );
}

function Tile({ icon: I, label, value, sub, tone, bar, className }: {
  icon: Icon; label: string; value: string; sub?: ReactNode; tone: Tone; bar?: number; className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col items-start gap-2 rounded-3xl border border-line bg-surface p-4 shadow-card sm:flex-row sm:items-center sm:gap-3", className)}>
      <span className={cn("grid size-11 shrink-0 place-items-center rounded-2xl", TONE_CLASSES[tone])}>
        <I className="size-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-ink-muted">{label}</span>
        <span className="block text-lg font-semibold tabular-nums text-ink">{value}</span>
        {bar != null && (
          <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-surface-muted" aria-hidden>
            <span className="block h-full rounded-full bg-as-teal" style={{ width: `${Math.max(0, Math.min(100, bar))}%` }} />
          </span>
        )}
        {sub && <span className="mt-0.5 block text-xs text-ink-subtle">{sub}</span>}
      </span>
    </div>
  );
}

function Stage({ icon: I, title, text, tone, last }: { icon: Icon; title: string; text: string; tone: Tone; last?: boolean }) {
  return (
    <li className="relative flex items-center gap-3">
      {!last && <span className="absolute left-[19px] top-10 h-3 w-0.5 bg-as-teal" aria-hidden />}
      <span className={cn("grid size-10 shrink-0 place-items-center rounded-full", TONE_CLASSES[tone])}><I className="size-5" aria-hidden /></span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-ink">{title}</span>
        <span className="block truncate text-xs text-ink-muted">{text}</span>
      </span>
    </li>
  );
}

function Update({ icon: I, tone, title, text, href }: { icon: Icon; tone: Tone; title: string; text: string; href?: string }) {
  const body = (
    <>
      <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", TONE_CLASSES[tone])}><I className="size-[18px]" aria-hidden /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-ink">{title}</span>
        <span className="block text-xs text-ink-muted">{text}</span>
      </span>
      {href && <ChevronRight className="size-4 shrink-0 text-ink-subtle" aria-hidden />}
    </>
  );
  return (
    <li>
      {href ? <Link href={href} className="flex items-center gap-3 rounded-2xl bg-surface-muted p-3 hover:bg-surface-soft">{body}</Link>
        : <div className="flex items-center gap-3 rounded-2xl bg-surface-muted p-3">{body}</div>}
    </li>
  );
}

function Figure({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="min-w-0 rounded-2xl bg-surface-muted p-3">
      <span className="block text-xs text-ink-muted">{label}</span>
      <span className="block truncate text-lg font-semibold tabular-nums text-ink">{value}</span>
      <span className="block truncate text-xs text-ink-subtle">{sub}</span>
    </div>
  );
}

function ActionRow({ onClick, disabled, why, icon: I, title, text, tone }: {
  onClick: () => void; disabled: boolean; why?: string; icon: Icon; title: string; text: string; tone: Tone;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={why}
      className="flex min-h-11 w-full items-center gap-3 rounded-2xl border border-line bg-surface p-3 text-left hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-60">
      <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", TONE_CLASSES[tone])}><I className="size-[18px]" aria-hidden /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-ink">{title}</span>
        <span className="block truncate text-xs text-ink-muted">{text}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-ink-subtle" aria-hidden />
    </button>
  );
}

function Collapsible({ id, icon: I, title, badge, children }: { id?: string; icon: Icon; title: string; badge?: ReactNode; children: ReactNode }) {
  return (
    <details id={id} className="group min-w-0 scroll-mt-24 rounded-3xl border border-line bg-surface shadow-card">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2 px-4 py-3 md:px-5 [&::-webkit-details-marker]:hidden">
        <I className="size-5 shrink-0 text-accent" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-base font-semibold text-ink">{title}</span>
        {badge}
        <ChevronDown className="size-5 shrink-0 text-ink-subtle transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="border-t border-line px-4 py-4 md:px-5">{children}</div>
    </details>
  );
}

function Health({ label, ok, text }: { label: string; ok: boolean; text: string }) {
  return (
    <li className="flex items-center gap-3">
      {ok ? <CircleCheck className="size-[18px] shrink-0 text-ok" aria-hidden /> : <TriangleAlert className="size-[18px] shrink-0 text-warn" aria-hidden />}
      <span className="w-28 shrink-0 font-medium text-ink">{label}</span>
      <span className="min-w-0 truncate text-ink-muted">{text}</span>
    </li>
  );
}

/** Tank level over the last 24 hours, from recorded readings only (0–100%). */
function TankTrend({ points, tz }: { points: { at: string; value: number }[]; tz: string }) {
  if (points.length < 2) return <p className="text-sm text-ink-muted">Not enough tank readings in the last 24 hours.</p>;
  const W = 600, H = 160;
  const t0 = new Date(points[0].at).getTime();
  const t1 = new Date(points[points.length - 1].at).getTime();
  const x = (t: string) => ((new Date(t).getTime() - t0) / Math.max(1, t1 - t0)) * W;
  const y = (v: number) => H - (Math.max(0, Math.min(100, v)) / 100) * H;
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(p.at).toFixed(1)},${y(Number(p.value)).toFixed(1)}`).join(" ");
  const last = points[points.length - 1];
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-40 w-full" role="img" aria-label={`Tank level, last 24 hours: now ${Math.round(last.value)}%`} preserveAspectRatio="none">
        {[25, 50, 75].map((g) => <line key={g} x1="0" x2={W} y1={y(g)} y2={y(g)} className="stroke-line" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />)}
        <path d={`${d} L${W},${H} L0,${H} Z`} className="fill-as-teal/10" />
        <path d={d} fill="none" className="stroke-as-teal" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="mt-1 flex flex-wrap justify-between gap-2 text-xs text-ink-subtle">
        <span>From {formatSiteTime(points[0].at, tz)}</span>
        <span>Now {Math.round(last.value)}% · lines at 25, 50 and 75%</span>
      </figcaption>
    </figure>
  );
}
