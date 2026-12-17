"use client";

import Link from "next/link";
import { useMemo } from "react";
import {
  Activity, CalendarDays, ChevronRight, CircleAlert, CircleCheck, CircleDashed, Droplets, Lightbulb, LoaderCircle,
  OctagonAlert, Power, RefreshCw, Sun, TriangleAlert, Wrench, type LucideIcon,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { formatAge, secondsSince } from "@/lib/format";
import {
  RANGES, activityHref, activityLabel, formatDuration, hoursUntil, type ActivityRow, type ChainStage, type DashboardSummary,
  type IncidentRow, type Insight, type Range,
} from "@/lib/dashboard/summary";
import { SITE_STATUS, TONE_CLASSES, type Tone } from "@/lib/status";
import { cn } from "@/lib/cn";

/** SVG cannot read CSS variables reliably; the charts mirror the water theme tokens (as-teal, accent). */
export const AQUA = "#00afce";
export const AQUA_INK = "#00738c";
const MUTED = "#cfdada";

/** `cn` joins classes without merging, so a card's colours and padding are chosen once, never overridden. */
export const card = "rounded-3xl border shadow-card";
export const panel = `${card} border-line bg-surface p-5`;

export function Panel({ title, icon: Icon, action, children, className, id }: {
  title: string; icon?: LucideIcon; action?: { href: string; label: string } | React.ReactNode; children: React.ReactNode; className?: string; id?: string;
}) {
  const hid = id ?? `p-${title.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  return (
    <section aria-labelledby={hid} className={cn(panel, "flex min-w-0 flex-col", className)}>
      <div className="flex items-center gap-2">
        {Icon && <Icon className="size-5 shrink-0 text-accent" aria-hidden />}
        <h2 id={hid} className="min-w-0 flex-1 truncate text-base font-semibold text-ink">{title}</h2>
        {action && typeof action === "object" && "href" in action ? (
          <Link href={action.href} className="inline-flex min-h-11 shrink-0 items-center gap-0.5 text-sm font-semibold text-accent hover:underline">
            {action.label} <ChevronRight className="size-4" aria-hidden />
          </Link>
        ) : action}
      </div>
      <div className="mt-3 min-w-0 flex-1">{children}</div>
    </section>
  );
}

/** Header: title, one line, the date range (kept in the URL) and the data's age. */
export function DashHeader({ title, subtitle, range, onRange, generatedAt, now, extra }: {
  title: string; subtitle: string; range: Range; onRange: (r: Range) => void; generatedAt?: string; now: number; extra?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
      <div className="min-w-0 flex-1 basis-72">
        <h1 className="font-serif text-[clamp(30px,3.4vw,44px)] leading-[1.05] tracking-[-0.02em] text-ink">{title}</h1>
        <p className="mt-1.5 text-[15px] text-ink-muted">{subtitle}</p>
      </div>
      {extra}
      <label className="relative inline-flex items-center">
        <span className="sr-only">Period</span>
        <CalendarDays className="pointer-events-none absolute left-3 size-4 text-ink-muted" aria-hidden />
        <select value={range} onChange={(e) => onRange(e.target.value as Range)}
          className="min-h-11 appearance-none rounded-xl border border-line bg-surface pl-9 pr-9 text-sm font-medium text-ink">
          {RANGES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
        </select>
        <ChevronRight className="pointer-events-none absolute right-3 size-4 rotate-90 text-ink-muted" aria-hidden />
      </label>
      <p className="inline-flex min-h-11 items-center gap-1.5 text-sm text-ink-muted" aria-live="polite">
        {generatedAt ? <CircleCheck className="size-4 text-ok" aria-hidden /> : <LoaderCircle className="size-4 animate-spin" aria-hidden />}
        {generatedAt ? `Updated ${formatAge(secondsSince(generatedAt, now))}` : "Loading"}
      </p>
    </div>
  );
}

export function KpiTile({ icon: Icon, label, value, sub, href, tone = "info", highlight = false }: {
  icon: LucideIcon; label: string; value: React.ReactNode; sub?: React.ReactNode; href: string; tone?: Tone; highlight?: boolean;
}) {
  return (
    <Link href={href} className={cn(card, "group flex min-h-28 items-center gap-3 p-4 transition-colors",
      highlight ? "border-as-navy bg-as-navy text-white" : "border-line bg-surface hover:border-accent/40")}>
      <span className={cn("grid size-11 shrink-0 place-items-center rounded-2xl", highlight ? "bg-white/15 text-white" : TONE_CLASSES[tone])}>
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("block text-sm", highlight ? "text-white/85" : "text-ink-muted")}>{label}</span>
        <span className={cn("block text-2xl font-semibold tabular-nums", highlight ? "text-white" : "text-ink")}>{value}</span>
        {sub && <span className={cn("block line-clamp-2 text-xs", highlight ? "text-white/80" : "text-ink-subtle")}>{sub}</span>}
      </span>
      <ChevronRight className={cn("size-5 shrink-0", highlight ? "text-white/80" : "text-ink-subtle group-hover:text-accent")} aria-hidden />
    </Link>
  );
}

/** A measure whose module is not built yet: honest, linked to that module's Coming soon page, never a made-up number. */
export function NotSetUpTile({ icon: Icon, label, href, why }: { icon: LucideIcon; label: string; href: string; why: string }) {
  return (
    <Link href={href} className={cn(card, "group flex min-h-28 items-center gap-3 border-line bg-surface p-4 hover:border-accent/40")}>
      <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-surface-muted text-ink-subtle"><Icon className="size-5" aria-hidden /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-ink-muted">{label}</span>
        <span className="block text-base font-semibold text-ink-muted">Not set up yet</span>
        <span className="block line-clamp-2 text-xs text-ink-subtle">{why}</span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-ink-subtle group-hover:text-accent" aria-hidden />
    </Link>
  );
}

export function PriorityAlert({ incident, now, compact = false }: { incident?: IncidentRow; now: number; compact?: boolean }) {
  if (!incident) {
    return (
      <div className={cn(card, "flex items-center gap-3 border-ok/30 bg-ok-soft/40 p-5")}>
        <CircleCheck className="size-7 shrink-0 text-ok" aria-hidden />
        <div>
          <p className="font-semibold text-ink">No open alerts</p>
          <p className="text-sm text-ink-muted">Every water system in view is working without an open incident.</p>
        </div>
      </div>
    );
  }
  const crit = incident.severity === "needs_attention";
  return (
    <Link href={`/alerts/${incident.reference.toLowerCase()}`} className={cn(card, "group flex items-center gap-4 p-5", crit ? "border-crit/30 bg-crit-soft/60" : "border-warn/30 bg-warn-soft/60")}>
      {crit ? <OctagonAlert className="size-8 shrink-0 text-crit" aria-hidden /> : <TriangleAlert className="size-8 shrink-0 text-warn" aria-hidden />}
      <div className="min-w-0 flex-1">
        {!compact && <p className={cn("text-sm font-semibold", crit ? "text-crit" : "text-warn")}>Priority alert</p>}
        <p className={cn("font-semibold text-ink", compact ? "text-lg" : "text-lg md:text-xl")}>{incident.title}</p>
        <p className="mt-0.5 text-sm text-ink-muted">
          {incident.reference} · {incident.site_name}
          {incident.assignee ? ` · ${incident.assignee} assigned` : ""} · {STATUS_WORD[incident.status]} ({formatAge(secondsSince(incident.detected_at, now))})
        </p>
      </div>
      <ChevronRight className="size-5 shrink-0 text-ink-subtle group-hover:text-accent" aria-hidden />
    </Link>
  );
}
const STATUS_WORD: Record<IncidentRow["status"], string> = {
  open: "Open", acknowledged: "Acknowledged", assigned: "In progress", recovered: "Verifying recovery",
};

const CHAIN_ICON: Record<ChainStage["tone"], LucideIcon> = {
  ok: CircleCheck, warn: TriangleAlert, crit: CircleAlert, off: CircleDashed, info: Power, none: CircleDashed,
};
const CHAIN_TEXT: Record<ChainStage["tone"], string> = {
  ok: "text-ok", warn: "text-warn", crit: "text-crit", off: "text-off", info: "text-accent", none: "text-ink-subtle",
};

/** Source → pumping → storage → distribution → metering, each with an icon and a word (never colour alone). */
export function HealthChain({ stages }: { stages: ChainStage[] }) {
  return (
    <ol className="grid grid-cols-5 gap-1" aria-label="Water journey">
      {stages.map((s, i) => {
        const Icon = CHAIN_ICON[s.tone];
        const body = (
          <>
            <span className="relative flex w-full items-center justify-center">
              {i > 0 && <span className="absolute right-1/2 top-1/2 mr-5 h-px w-[calc(100%-2.5rem)] -translate-y-1/2 bg-line" aria-hidden />}
              <span className={cn("grid size-10 place-items-center rounded-full border-2 bg-surface", CHAIN_TEXT[s.tone], s.tone === "none" ? "border-line" : "border-current")}>
                <Icon className="size-5" aria-hidden />
              </span>
            </span>
            <span className="mt-1.5 block text-xs font-semibold text-ink sm:text-sm">{s.label}</span>
            <span className={cn("block text-xs sm:text-sm", CHAIN_TEXT[s.tone])}>{s.state}</span>
          </>
        );
        return (
          <li key={s.key} className="min-w-0 text-center">
            {s.href ? <Link href={s.href} className="block rounded-xl py-1 hover:bg-surface-muted">{body}</Link> : <div className="py-1">{body}</div>}
          </li>
        );
      })}
    </ol>
  );
}

export function StorageGauge({ level, pctPerHour, readings, measuredAt, now }: {
  level: number | null; pctPerHour: number | null; readings: number; measuredAt?: string; now: number;
}) {
  if (level == null) return <p className="text-sm text-ink-muted">No recent storage reading.</p>;
  const pct = Math.max(0, Math.min(100, Math.round(level)));
  const tone: Tone = pct < 20 ? "crit" : pct < 40 ? "warn" : "ok";
  const h = hoursUntil(pct, pctPerHour, readings);
  return (
    <div className="flex items-center gap-5">
      <div className="relative h-32 w-24 shrink-0 overflow-hidden rounded-2xl border-2 border-as-navy/70 bg-surface" role="img" aria-label={`Storage ${pct}% full`}>
        <div className={cn("absolute inset-x-0 bottom-0", tone === "crit" ? "bg-as-orange/80" : "bg-as-teal/70")} style={{ height: `${pct}%` }} />
        <span className="absolute inset-0 grid place-items-center text-xl font-semibold tabular-nums text-ink">{pct}%</span>
      </div>
      <div className="min-w-0 space-y-2 text-sm">
        <p className="text-ink-muted">{pct}% of capacity</p>
        <p className={cn("text-lg font-semibold", tone === "crit" ? "text-crit" : tone === "warn" ? "text-warn" : "text-ok")}>
          {tone === "crit" ? "Critically low" : tone === "warn" ? "Low" : "Healthy"}
        </p>
        <div className="border-t border-line pt-2">
          <p className="text-ink-muted">Estimated supply</p>
          <p className="font-semibold text-ink">
            {h != null ? formatDuration(h) : pctPerHour != null && readings >= 12 ? "Stable or filling" : "Not enough data yet"}
          </p>
          <p className="text-xs text-ink-subtle">At the last 24 hours&apos; rate{measuredAt ? ` · read ${formatAge(secondsSince(measuredAt, now))}` : ""}</p>
        </div>
      </div>
    </div>
  );
}

export function PumpSolar({ pump, solar, flow }: { pump?: number; solar?: number; flow?: number }) {
  const row = (Icon: LucideIcon, label: string, value: string, tone: Tone) => (
    <div className="flex items-center gap-3 rounded-2xl bg-surface-muted p-3">
      <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", TONE_CLASSES[tone])}><Icon className="size-5" aria-hidden /></span>
      <span><span className="block text-sm text-ink-muted">{label}</span><span className="block font-semibold text-ink">{value}</span></span>
    </div>
  );
  return (
    <div className="grid gap-2">
      {row(Power, "Pump", pump == null ? "No recent data" : pump >= 1 ? `Running${flow != null ? ` · ${flow.toFixed(1)} m³/h` : ""}` : "Off", pump == null ? "off" : pump >= 1 ? "ok" : "info")}
      {row(Sun, "Solar generation", solar == null ? "No recent data" : `${solar.toFixed(2)} kW`, solar == null ? "off" : "warn")}
    </div>
  );
}

/** Water supplied per hour or day, from the flow readings. Consumption is shown only once meters measure it. */
export function SupplyChart({ supply, timezone = "Africa/Nairobi", height = 200, consumedToday = null }: { supply: DashboardSummary["supply"]; timezone?: string; height?: number; consumedToday?: number | null }) {
  const fmt = useMemo(() => new Intl.DateTimeFormat("en-KE", supply.bucket === "hour"
    ? { timeZone: timezone, hour: "2-digit", hour12: false }
    : { timeZone: timezone, weekday: supply.series.length <= 7 ? "short" : undefined, day: supply.series.length > 7 ? "numeric" : undefined, month: supply.series.length > 7 ? "short" : undefined }), [supply.bucket, supply.series.length, timezone]);
  const data = supply.series.map((p) => ({ label: fmt.format(Date.parse(p.at)), m3: p.m3, readings: p.readings }));
  const hasData = data.some((d) => d.m3 != null);
  return (
    <div>
      <div style={{ height }} role="img" aria-label={`Water supplied, ${supply.total_m3} m³ in total`}>
        {!hasData ? (
          <p className="grid h-full place-items-center text-sm text-ink-muted">No flow readings in this period.</p>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -12 }}>
              <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" tick={{ fill: "var(--ink-subtle)", fontSize: 12 }} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={8} />
              <YAxis tick={{ fill: "var(--ink-subtle)", fontSize: 12 }} tickLine={false} axisLine={false} width={44} />
              <Tooltip formatter={(v) => (v == null ? "No readings" : `${v} m³`)} cursor={false} />
              <Bar dataKey="m3" name="Supplied" fill={AQUA_INK} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: AQUA_INK }} aria-hidden /> Supplied ({supply.total_m3} m³)</span>
        <Link href="/smart-meters" className="inline-flex items-center gap-1.5 hover:underline">
          <span className="size-2.5 rounded-sm border border-dashed border-ink-subtle" aria-hidden />
          {consumedToday == null ? "Consumed: not measured yet (no smart meters)" : `Consumed today (smart meters): ${consumedToday.toLocaleString("en-KE", { maximumFractionDigits: 1 })} m³`}
        </Link>
      </div>
    </div>
  );
}

/** A ring with the share in words beside it (status always with an icon and a word). */
export function Ring({ value, total, caption, rows }: {
  value: number; total: number; caption: string; rows: { label: string; count: number; tone: Tone; icon: LucideIcon }[];
}) {
  const pct = total ? Math.round((value / total) * 100) : 0;
  const data = total ? [{ v: value }, { v: total - value }] : [{ v: 0 }, { v: 1 }];
  return (
    <div className="flex flex-wrap items-center gap-5">
      <div className="relative size-32 shrink-0" role="img" aria-label={`${pct}% ${caption}`}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="v" innerRadius="74%" outerRadius="100%" startAngle={90} endAngle={-270} stroke="none" isAnimationActive={false}>
              <Cell fill={AQUA} /><Cell fill={MUTED} />
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <span className="absolute inset-0 grid place-items-center text-center">
          <span><span className="block text-2xl font-semibold tabular-nums text-ink">{total ? `${pct}%` : "–"}</span><span className="block text-xs text-ink-muted">{caption}</span></span>
        </span>
      </div>
      <ul className="min-w-40 flex-1 space-y-2 text-sm">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center gap-2">
            <r.icon className={cn("size-4 shrink-0", TONE_CLASSES[r.tone].split(" ")[0])} aria-hidden />
            <span className="flex-1 text-ink-muted">{r.label}</span>
            <span className="font-semibold tabular-nums text-ink">{r.count}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function HealthRing({ health }: { health: DashboardSummary["health"] }) {
  return (
    <Ring value={health.normal} total={health.total} caption="Operational" rows={[
      { label: "Running normally", count: health.normal, tone: "ok", icon: CircleCheck },
      { label: "With issues", count: health.issues, tone: "warn", icon: TriangleAlert },
      { label: "Offline", count: health.offline, tone: "off", icon: CircleDashed },
    ]} />
  );
}

export function MaintenanceRing({ m }: { m: DashboardSummary["maintenance"] }) {
  const total = m.completed + m.in_progress + m.awaiting + m.verifying;
  return (
    <Ring value={m.completed} total={total} caption="Completed" rows={[
      { label: "Completed", count: m.completed, tone: "ok", icon: CircleCheck },
      { label: "In progress", count: m.in_progress, tone: "info", icon: Wrench },
      { label: "Verifying recovery", count: m.verifying, tone: "info", icon: Activity },
      { label: "Awaiting a technician", count: m.awaiting, tone: "warn", icon: TriangleAlert },
    ]} />
  );
}

export function StatTriple({ items }: { items: { label: string; value: number | string; tone?: Tone; href: string }[] }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {items.map((i) => (
        <Link key={i.label} href={i.href} className="rounded-2xl border border-line px-2 py-3 text-center hover:border-accent/40">
          <span className={cn("block text-2xl font-semibold tabular-nums", i.tone === "crit" ? "text-crit" : i.tone === "warn" ? "text-warn" : "text-ink")}>{i.value}</span>
          <span className="block text-xs text-ink-muted">{i.label}</span>
        </Link>
      ))}
    </div>
  );
}

/** SMS statuses are honest: "Delivered" only on Africa's Talking's report; demo-site messages are "Sent". */
export function CommsStats({ c }: { c: NonNullable<DashboardSummary["communications"]> }) {
  return (
    <StatTriple items={[
      { label: "SMS delivered", value: c.delivered, href: "/communications/delivery" },
      { label: "Awaiting response", value: c.awaiting_ack, tone: c.awaiting_ack ? "warn" : undefined, href: "/communications/sent" },
      { label: "Failed", value: c.failed, tone: c.failed ? "crit" : undefined, href: "/communications/delivery" },
    ]} />
  );
}

export function IncidentList({ list, now, showSite = true }: { list: IncidentRow[]; now: number; showSite?: boolean }) {
  if (!list.length) return <p className="text-sm text-ink-muted">No open incidents.</p>;
  return (
    <ul className="divide-y divide-line">
      {list.map((i) => (
        <li key={i.id}>
          <Link href={`/alerts/${i.reference.toLowerCase()}`} className="flex min-h-14 items-center gap-3 rounded-xl px-1 py-2 hover:bg-surface-muted">
            {i.severity === "needs_attention" ? <OctagonAlert className="size-5 shrink-0 text-crit" aria-hidden /> : <TriangleAlert className="size-5 shrink-0 text-warn" aria-hidden />}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-ink">{i.title}{showSite ? ` – ${i.site_name}` : ""}</span>
              <span className="block truncate text-xs text-ink-muted">{i.reference} · {formatAge(secondsSince(i.detected_at, now))}{i.assignee ? ` · ${i.assignee}` : ""}</span>
            </span>
            <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold", i.status === "assigned" ? "bg-warn-soft text-warn" : i.status === "recovered" ? "bg-ok-soft text-ok" : "bg-info-soft text-accent")}>
              {STATUS_WORD[i.status]}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function ActivityList({ rows, now, empty = "No activity in this period." }: { rows: ActivityRow[]; now: number; empty?: string }) {
  if (!rows.length) return <p className="text-sm text-ink-muted">{empty}</p>;
  return (
    <ul className="divide-y divide-line">
      {rows.map((r) => {
        const ref = typeof r.details?.reference === "string" ? r.details.reference : typeof r.details?.name === "string" ? r.details.name : null;
        const Icon = /fail|reject/.test(r.action) ? CircleAlert : /detected|reported/.test(r.action) ? TriangleAlert : /assign|work|repair/.test(r.action) ? Wrench : CircleCheck;
        return (
          <li key={r.id}>
            <Link href={activityHref(r)} className="flex min-h-12 items-center gap-3 rounded-xl px-1 py-1.5 hover:bg-surface-muted">
              <Icon className="size-4 shrink-0 text-accent" aria-hidden />
              <span className="min-w-0 flex-1 truncate text-sm text-ink">
                <b className="font-semibold">{activityLabel(r.action)}</b>
                {(ref || r.actor) && <span className="text-ink-muted"> · {[ref, r.actor].filter(Boolean).join(" · ")}</span>}
              </span>
              <span className="shrink-0 text-xs text-ink-subtle">{formatAge(secondsSince(r.occurred_at, now))}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Evidence-based insights: deterministic rules over recorded data, never AI and never a guess. */
export function InsightsPanel({ items, onFocus, className }: { items: Insight[]; onFocus?: (siteId: string) => void; className?: string }) {
  return (
    <Panel title="Insights" icon={Lightbulb} className={className}>
      {!items.length ? (
        <p className="text-sm text-ink-muted">Nothing unusual in the recorded readings and incidents for this period.</p>
      ) : (
        <ul className="space-y-2">
          {items.slice(0, 3).map((i) => (
            <li key={i.id} className="flex items-start gap-3 rounded-2xl bg-surface-muted p-3">
              <Droplets className={cn("mt-0.5 size-5 shrink-0", TONE_CLASSES[i.tone].split(" ")[0])} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink">{i.title}</span>
                <span className="block text-xs text-ink-muted">{i.evidence}</span>
              </span>
              {i.siteId && onFocus && i.href === "/dashboard" ? (
                <button type="button" onClick={() => onFocus(i.siteId!)} className="min-h-9 shrink-0 text-sm font-semibold text-accent hover:underline">Review</button>
              ) : (
                <Link href={i.href} className="inline-flex min-h-9 shrink-0 items-center text-sm font-semibold text-accent hover:underline">Review</Link>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-ink-subtle">Based on recorded readings and incidents (rules, not AI).</p>
    </Panel>
  );
}

export function SystemsList({ systems, now, onFocus }: { systems: DashboardSummary["systems"]; now: number; onFocus: (id: string) => void }) {
  if (!systems.length) return <p className="text-sm text-ink-muted">No water systems are linked yet.</p>;
  return (
    <ul className="divide-y divide-line">
      {systems.map((s) => {
        const meta = SITE_STATUS[s.status];
        return (
          <li key={s.site_id}>
            <button type="button" onClick={() => onFocus(s.site_id)} className="flex min-h-14 w-full items-center gap-3 rounded-xl px-1 py-2 text-left hover:bg-surface-muted">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-ink">{s.name}</span>
                <span className="block truncate text-xs text-ink-muted">{s.location} · updated {formatAge(secondsSince(s.last_reading_at, now))}</span>
              </span>
              <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold", TONE_CLASSES[meta.tone])}>
                <meta.icon className="size-3.5" aria-hidden /> {meta.label}
              </span>
              <ChevronRight className="size-4 shrink-0 text-ink-subtle" aria-hidden />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function LoadingGrid() {
  return (
    <div className="grid gap-4 md:grid-cols-4" aria-label="Loading">
      {Array.from({ length: 8 }, (_, i) => <div key={i} className={cn("h-28 animate-pulse rounded-3xl bg-surface-muted", i > 3 && "md:col-span-2 h-56")} />)}
    </div>
  );
}

export function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className={cn(panel, "flex flex-col gap-3 sm:flex-row sm:items-center")} role="alert">
      <p className="flex-1 text-sm font-medium text-crit">The dashboard could not load. Check your connection.</p>
      <Button variant="secondary" onClick={onRetry}><RefreshCw className="size-4" aria-hidden /> Try again</Button>
    </div>
  );
}

