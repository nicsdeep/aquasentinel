"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Bell, Building2, ChartColumn, ChevronDown, CircleCheck, CircleDashed, Droplets, Eye, Gauge, Landmark, MessageCircle,
  Network, ShieldCheck, TriangleAlert, UserRound, Users, Wallet, Wrench, type LucideIcon,
} from "lucide-react";
import { WorkspaceSwitch } from "@/components/admin/workspace-switch";
import { SiteNextAction } from "@/components/operator-home/operator-home";
import { SitePumpControl } from "@/components/incidents/pump-request";
import { useAdminScope } from "@/lib/auth/admin-scope";
import { must, useLive } from "@/lib/comms/use-live";
import { collectionRate, kes, m3, type BillingSummary } from "@/lib/billing/format";
import { RANGES, healthChain, insights, parseRange, type DashboardSummary, type Range } from "@/lib/dashboard/summary";
import { SITE_STATUS, TONE_CLASSES } from "@/lib/status";
import { getSupabase } from "@/lib/supabase/client";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/cn";
import { CoverageMap, SystemMap } from "./coverage-map";
import type { DashboardVariant } from "./variant";
import {
  ActivityList, CommsStats, DashHeader, HealthChain, HealthRing, IncidentList, InsightsPanel, KpiTile, LoadError,
  LoadingGrid, MaintenanceRing, NotSetUpTile, Panel, PriorityAlert, PumpSolar, Ring, StatTriple, StorageGauge, SupplyChart,
  SystemsList, card, panel,
} from "./sections";

/** Tables whose changes reach the dashboard within about a second (Realtime), with a 60 s safety poll. */
const LIVE_TABLES = ["readings", "incidents", "audit_log", "sms_messages", "notifications", "organisation_sites"];


/** Date range, kept in the URL so links, Back and sharing keep it. */
function useRange(): [Range, (r: Range) => void] {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const range = parseRange(params.get("range"));
  return [range, (r) => {
    const next = new URLSearchParams(params);
    next.set("range", r);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  }];
}

/**
 * The one administrator dashboard (Unified administration). Every number comes from `dashboard_summary`, which decides
 * the scope and what each perspective may see in the database. Measures without a data source yet say "Not set up
 * yet" and open the module that would provide it; nothing is copied from the mockups.
 */
export function AdminDashboard({ variant }: { variant: DashboardVariant }) {
  const scope = useAdminScope();
  const now = useNow();
  const [range, setRange] = useRange();
  const days = RANGES.find((r) => r.key === range)!.days;
  const site = variant === "system" || variant === "site" ? scope.siteId : null;
  const org = site ? null : (scope.org?.id ?? null);
  const { data, failed, reload } = useLive<DashboardSummary>(site, LIVE_TABLES, async () => {
    const result = must<DashboardSummary & { error?: string }>(
      await getSupabase()!.rpc("dashboard_summary", { p_org: org, p_site: site, p_days: days }),
    );
    if (result.error) throw new Error(result.error);
    return result;
  });
  const systemIds = (data?.systems ?? []).map((x) => x.site_id).join(",");
  const { data: billing } = useLive<BillingSummary | null>(site, ["customers", "meters", "bills", "payments"], async () => {
    if (!systemIds) return null;
    return must<BillingSummary | null>(await getSupabase()!.rpc("billing_summary", { p_sites: systemIds.split(",") }));
  }, systemIds);
  // A new period reloads at once (a new scope remounts this component, so no earlier scope's data is ever shown).
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    void reload();
  }, [days, reload]);

  const header = HEADERS[variant](scope.org?.name ?? "", data?.systems[0]?.name ?? "");
  const head = (
    <DashHeader title={header.title} subtitle={header.subtitle} range={range} onRange={setRange} generatedAt={data?.scope.generated_at}
      now={now} extra={variant === "super" && !scope.readOnly ? <ViewAs /> : undefined} />
  );
  // Data from another period stays on screen only while the new period loads.
  const stale = data && data.scope.days !== days;
  if (!data) {
    return <div className="mx-auto max-w-[88rem] space-y-5">{head}{failed ? <LoadError onRetry={() => void reload()} /> : <LoadingGrid />}</div>;
  }
  const props: ViewProps = { s: data, b: billing ?? null, now, focus: scope.focusSite, reload };
  return (
    <div className={cn("mx-auto max-w-[88rem] space-y-4 transition-opacity", stale && "opacity-60")} aria-busy={!!stale}>
      {head}
      {failed && <LoadError onRetry={() => void reload()} />}
      {variant === "super" && <SuperView {...props} />}
      {variant === "county" && <CountyView {...props} />}
      {variant === "company" && <CompanyView {...props} />}
      {variant === "committee" && <CommitteeView {...props} />}
      {variant === "system" && <SystemView {...props} />}
      {variant === "site" && <SiteView {...props} />}
    </div>
  );
}

const HEADERS: Record<DashboardVariant, (org: string, system: string) => { title: string; subtitle: string }> = {
  super: () => ({ title: "Super administrator console", subtitle: "Water management across counties, companies and communities." }),
  county: (org) => ({ title: "County oversight", subtitle: `${org} · water service and infrastructure performance.` }),
  company: (org) => ({ title: org, subtitle: "Company operations, performance and service delivery." }),
  committee: (org) => ({ title: org, subtitle: "Local operations overview." }),
  system: (_o, system) => ({ title: "System overview", subtitle: `Key information for ${system || "this water system"}.` }),
  site: () => ({ title: "Dashboard", subtitle: "System overview, key indicators and recent activity." }),
};

interface ViewProps { s: DashboardSummary; b: BillingSummary | null; now: number; focus: (id: string | null) => void; reload: () => Promise<void> }

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const orgCount = (s: DashboardSummary, kind: "county" | "company" | "committee") => s.platform?.organisations.find((o) => o.kind === kind);

/** Customers, meters and collections from `billing_summary`; "Not set up yet" only where there is no data source. */
function CustomersTile({ b, label = "Customers" }: { b: BillingSummary | null; label?: string }) {
  if (!b || !b.customers) return <NotSetUpTile icon={UserRound} label={label} href="/customers" why="No customers registered yet" />;
  return <KpiTile icon={UserRound} label={label} value={b.customers} sub={`${b.meters} meters${b.customers_new_month ? ` · ${b.customers_new_month} new this month` : ""}`} href="/customers" />;
}
function RevenueTile({ b, label = "Revenue collected" }: { b: BillingSummary | null; label?: string }) {
  if (!b || !b.last_month) return <NotSetUpTile icon={Wallet} label={label} href="/billing" why="No bills issued yet" />;
  const rate = collectionRate(b.last_month.billed, b.last_month.collected);
  return <KpiTile icon={Wallet} label={label} value={kes(b.last_month.collected)} sub={`${rate ?? 0}% of ${kes(b.last_month.billed)} billed · ${b.last_month.month}`} href="/billing" tone={rate != null && rate >= 80 ? "ok" : "warn"} />;
}
function MetersTile({ b }: { b: BillingSummary | null }) {
  if (!b || !b.meters) return <NotSetUpTile icon={Gauge} label="Active meters" href="/smart-meters" why="No meters registered yet" />;
  return <KpiTile icon={Gauge} label="Active meters" value={b.meters} sub={b.higher ? `${b.higher} using more than usual` : "All within their usual use"} href="/smart-meters" tone={b.higher ? "warn" : "info"} />;
}
function ConsumptionTile({ b }: { b: BillingSummary | null }) {
  if (!b || !b.meters) return <NotSetUpTile icon={Droplets} label="Water consumed today" href="/smart-meters" why="No smart meters registered yet" />;
  const top = b.by_zone[0];
  return <KpiTile icon={Droplets} label="Water consumed today" value={m3(b.today_m3)} sub={top ? `Most in ${top.zone} (${m3(top.m3)})` : "From smart meters"} href="/smart-meters" />;
}

/** View as (Super administrator), in the console header as in the owner's mockup; the same list as the account menu. */
function ViewAs() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="dialog"
        className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-muted">
        <Eye className="size-4 text-accent" aria-hidden /> View as <ChevronDown className="size-4 text-ink-muted" aria-hidden />
      </button>
      {open && (
        <div role="dialog" aria-label="View as"
          className="absolute right-0 top-full z-40 mt-2 max-h-[70dvh] w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-line bg-surface p-2 shadow-card">
          <p className="px-3 pb-2 pt-1 text-xs text-ink-muted">A read-only preview. Organisation previews are recorded in the audit log.</p>
          <WorkspaceSwitch onPicked={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}

function AlertsStrip({ s }: { s: DashboardSummary }) {
  const n = s.incidents.active;
  if (!n) {
    return (
      <div className={cn(card, "flex items-center gap-3 border-ok/30 bg-ok-soft/40 px-5 py-4")}>
        <CircleCheck className="size-6 text-ok" aria-hidden />
        <p className="font-semibold text-ink">No active alerts</p>
      </div>
    );
  }
  return (
    <div className={cn(card, "flex flex-wrap items-center gap-x-5 gap-y-2 border-crit/30 bg-crit-soft/60 px-5 py-4")}>
      <TriangleAlert className="size-7 text-crit" aria-hidden />
      <p className="text-xl font-semibold text-crit">{plural(n, "active alert")}</p>
      <p className="text-sm text-ink-muted">{s.incidents.needs_attention} need attention · {s.incidents.warning} warning</p>
      <Link href="/alerts" className="ml-auto inline-flex min-h-11 items-center rounded-full border border-accent px-4 text-sm font-semibold text-accent hover:bg-accent/5">
        View alerts
      </Link>
    </div>
  );
}

function SuperView({ s, b, now, focus, reload }: ViewProps) {
  const counties = orgCount(s, "county"), companies = orgCount(s, "company"), committees = orgCount(s, "committee");
  const perf: { label: string; icon: LucideIcon; done: number; total: number; unit: string }[] = [
    { label: "Counties", icon: Landmark, done: counties?.with_systems ?? 0, total: counties?.total ?? 0, unit: "with water systems" },
    { label: "Water companies", icon: Building2, done: companies?.with_systems ?? 0, total: companies?.total ?? 0, unit: "with water systems" },
    { label: "Water committees", icon: Users, done: committees?.with_systems ?? 0, total: committees?.total ?? 0, unit: "with water systems" },
    { label: "Water systems", icon: Network, done: s.health.normal, total: s.health.total, unit: "running normally" },
  ];
  return (
    <>
      <div className="grid gap-3 min-[420px]:grid-cols-2 lg:grid-cols-5">
        <KpiTile icon={Landmark} label="Counties" value={counties?.total ?? 0} href="/organisations" />
        <KpiTile icon={Building2} label="Water companies" value={companies?.total ?? 0} href="/organisations" />
        <KpiTile icon={Users} label="Water committees" value={committees?.total ?? 0} href="/organisations" />
        <KpiTile icon={Network} label="Water systems" value={s.health.total} sub={`${s.health.normal} normal`} href="/water-systems" />
        <KpiTile icon={UserRound} label="Active users" value={s.platform?.users ?? 0} href="/users" />
      </div>
      <AlertsStrip s={s} />
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-5"><CoverageMap mapClass="h-80" systems={s.systems} canEdit onFocus={focus} onSaved={() => void reload()} /></div>
        <Panel title="Water supply & consumption" icon={Droplets} action={{ href: "/reports", label: "Reports" }} className="lg:col-span-4">
          <SupplyChart supply={s.supply} consumedToday={b?.meters ? b.today_m3 : null} />
        </Panel>
        <Panel title="System health" icon={Gauge} className="lg:col-span-3"><HealthRing health={s.health} /></Panel>
      </div>
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:col-span-7">
          <RevenueTile b={b} label="Revenue overview" />
          <CustomersTile b={b} label="Customers & communities" />
          <Panel title="Organisation performance" icon={ChartColumn} action={{ href: "/organisations", label: "Organisations" }} className="sm:col-span-2">
            <ul className="space-y-3">
              {perf.map((p) => {
                const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
                return (
                  <li key={p.label} className="grid grid-cols-[1.25rem_minmax(0,7.5rem)_1fr_auto] items-center gap-3 text-sm">
                    <p.icon className="size-4 text-accent" aria-hidden />
                    <span className="truncate text-ink">{p.label}</span>
                    <span className="h-2.5 overflow-hidden rounded-full bg-surface-muted" role="img" aria-label={`${p.done} of ${p.total} ${p.unit}`}>
                      <span className="block h-full rounded-full bg-as-teal-strong" style={{ width: `${pct}%` }} />
                    </span>
                    <span className="tabular-nums text-ink-muted">{p.done} / {p.total}</span>
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 text-xs text-ink-subtle">Organisations with linked water systems; water systems running normally.</p>
          </Panel>
        </div>
        <Panel title="Recent activity" icon={CircleCheck} action={{ href: "/security-audit", label: "View all" }} className="lg:col-span-5">
          <ActivityList rows={s.activity} now={now} />
        </Panel>
      </div>
      <div className="grid gap-4 lg:grid-cols-12">
        <Panel title={`Water systems (${s.systems.length})`} icon={Network} className="lg:col-span-6"><SystemsList systems={s.systems} now={now} onFocus={focus} /></Panel>
        <Panel title="Audit events" icon={ShieldCheck} action={{ href: "/security-audit", label: "View all" }} className="lg:col-span-6">
          <ActivityList rows={s.platform?.audit ?? []} now={now} empty="No administration events in this period." />
        </Panel>
      </div>
    </>
  );
}

/** County oversight: water-system status, readings and incidents only; never names, contacts, messages or the audit log. */
function CountyView({ s, b, now, focus, reload }: ViewProps) {
  const reliability = s.health.total ? Math.round((s.health.normal / s.health.total) * 100) : null;
  return (
    <>
      <div className="grid gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
        <KpiTile icon={Droplets} label="Water systems" value={s.health.total} sub="Linked to the county" href="/water-systems" highlight />
        <NotSetUpTile icon={Users} label="Water coverage" href="/customers" why="Needs household records" />
        <KpiTile icon={Network} label="Infrastructure reliability" value={reliability == null ? "–" : `${reliability}%`} sub="Systems running normally" href="/infrastructure" />
        <KpiTile icon={TriangleAlert} label="Active incidents" value={s.incidents.active} tone={s.incidents.active ? "crit" : "ok"}
          sub={`${s.incidents.needs_attention} need attention · ${s.incidents.warning} warning`} href="/alerts" />
      </div>
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-5"><CoverageMap title="County water coverage" systems={s.systems} canEdit={false} onFocus={focus} onSaved={() => void reload()} /></div>
        <Panel title="Water supply trend" icon={Droplets} action={{ href: "/reports", label: "Reports" }} className="lg:col-span-4"><SupplyChart supply={s.supply} consumedToday={b?.meters ? b.today_m3 : null} /></Panel>
        <Panel title="Service availability" icon={Gauge} className="lg:col-span-3">
          <Ring value={s.health.normal} total={s.health.total} caption="On service" rows={[
            { label: "Operational", count: s.health.normal, tone: "ok", icon: CircleCheck },
            { label: "Partial service", count: s.health.issues, tone: "warn", icon: TriangleAlert },
            { label: "Not reporting", count: s.health.offline, tone: "off", icon: CircleDashed },
          ]} />
        </Panel>
      </div>
      <div className="grid gap-4 lg:grid-cols-12">
        <Panel title={`Active incidents (${s.incidents.active})`} icon={TriangleAlert} action={{ href: "/alerts", label: "View all" }} className="lg:col-span-5">
          <IncidentList list={s.incidents.list} now={now} />
        </Panel>
        <Panel title="Maintenance progress" icon={Wrench} action={{ href: "/maintenance", label: "Maintenance" }} className="lg:col-span-4"><MaintenanceRing m={s.maintenance} /></Panel>
        <InsightsPanel items={insights(s, now)} onFocus={focus} className="lg:col-span-3" />
      </div>
      <Panel title="Recent activity" icon={CircleCheck} action={{ href: "/alerts", label: "View all" }}>
        <ActivityList rows={s.activity} now={now} />
      </Panel>
    </>
  );
}

function CompanyView({ s, b, now, focus }: ViewProps) {
  return (
    <>
      {s.incidents.list[0] && <PriorityAlert incident={s.incidents.list[0]} now={now} />}
      <div className="grid gap-3 min-[420px]:grid-cols-2 lg:grid-cols-5">
        <KpiTile icon={Droplets} label="Total production" value={`${s.supply.total_m3} m³`} sub="From flow readings" href="/reports" />
        <NotSetUpTile icon={Network} label="Total distributed" href="/infrastructure" why="Needs an outlet flow sensor" />
        <CustomersTile b={b} />
        <MetersTile b={b} />
        <NotSetUpTile icon={Droplets} label="Non-revenue water" href="/billing" why="Needs meters and billing" />
      </div>
      <div className="grid gap-4 lg:grid-cols-12">
        <Panel title="Production and distribution" icon={ChartColumn} action={{ href: "/reports", label: "View details" }} className="lg:col-span-5"><SupplyChart supply={s.supply} consumedToday={b?.meters ? b.today_m3 : null} /></Panel>
        <Panel title={`Assigned water systems (${s.systems.length})`} icon={Network} className="lg:col-span-4"><SystemsList systems={s.systems} now={now} onFocus={focus} /></Panel>
        <Panel title="Water supply status" icon={Gauge} className="lg:col-span-3"><HealthRing health={s.health} /></Panel>
      </div>
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:col-span-7">
          <RevenueTile b={b} label="Billing and collection" />
          <ConsumptionTile b={b} />
        </div>
        <Panel title="Maintenance" icon={Wrench} action={{ href: "/maintenance", label: "View tasks" }} className="lg:col-span-5">
          <StatTriple items={[
            { label: "Awaiting a technician", value: s.maintenance.awaiting, tone: s.maintenance.awaiting ? "warn" : undefined, href: "/alerts" },
            { label: "In progress", value: s.maintenance.in_progress, href: "/maintenance" },
            { label: "Completed", value: s.maintenance.completed, href: "/maintenance" },
          ]} />
        </Panel>
      </div>
      <div className="grid gap-4 lg:grid-cols-12">
        <Panel title={`Active incidents (${s.incidents.active})`} icon={TriangleAlert} action={{ href: "/alerts", label: "View all" }} className="lg:col-span-6">
          <IncidentList list={s.incidents.list} now={now} />
        </Panel>
        <Panel title="Recent activity" icon={CircleCheck} action={{ href: "/security-audit", label: "View all" }} className="lg:col-span-6">
          <ActivityList rows={s.activity} now={now} />
        </Panel>
      </div>
    </>
  );
}

/** The water system the single-system panels describe: the most urgent one in scope (the list is sorted that way). */
function primary(s: DashboardSummary) {
  const sys = s.systems[0];
  const latest = s.latest.filter((l) => l.site_id === sys?.site_id);
  return {
    sys,
    latest,
    storage: s.storage.find((x) => x.site_id === sys?.site_id),
    incidents: s.incidents.list.filter((i) => i.site_id === sys?.site_id),
    value: (m: string) => latest.find((l) => l.metric === m),
  };
}

function CommitteeView({ s, b, now, focus }: ViewProps) {
  const p = primary(s);
  const tank = p.value("tank_level");
  const flow = p.value("flow_rate");
  const meta = p.sys ? SITE_STATUS[p.sys.status] : null;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className={cn(card, "flex min-h-28 items-center gap-4 border-line bg-surface p-4")}>
          <span className={cn("grid size-11 shrink-0 place-items-center rounded-2xl", meta ? TONE_CLASSES[meta.tone] : "bg-surface-muted text-ink-subtle")}>
            {meta ? <meta.icon className="size-5" aria-hidden /> : <Droplets className="size-5" aria-hidden />}
          </span>
          <div className="min-w-0">
            <p className="text-sm text-ink-muted">Water availability{p.sys && s.systems.length > 1 ? ` · ${p.sys.name}` : ""}</p>
            <p className="text-2xl font-semibold text-ink">{meta?.label ?? "No water system"}</p>
            <p className="text-xs text-ink-subtle">{meta?.summary ?? "No water system is linked yet."}</p>
          </div>
        </div>
        <KpiTile icon={Droplets} label="Source (intake)" value={flow ? `${flow.value.toFixed(1)} m³/h` : "–"} sub={flow ? "Flow from the intake" : "No recent reading"} href="/infrastructure" />
        <KpiTile icon={Gauge} label="Storage tank" value={tank ? `${Math.round(tank.value)}%` : "–"} sub={tank ? "Of capacity" : "No recent reading"} href="/infrastructure"
          tone={tank && tank.value < 20 ? "crit" : "info"} />
        <CustomersTile b={b} label="Customers served" />
      </div>
      <div className="grid gap-4 lg:grid-cols-12">
        <Panel title="Water supply & use" icon={ChartColumn} action={{ href: "/reports", label: "View details" }} className="lg:col-span-5"><SupplyChart supply={s.supply} consumedToday={b?.meters ? b.today_m3 : null} /></Panel>
        <div className="min-w-0 lg:col-span-3"><RevenueTile b={b} label="Collections" /></div>
        <Panel title={`Open incidents (${s.incidents.active})`} icon={TriangleAlert} action={{ href: "/alerts", label: "View all" }} className="lg:col-span-4">
          <IncidentList list={s.incidents.list.slice(0, 2)} now={now} showSite={s.systems.length > 1} />
          <Link href="/maintenance" className="mt-2 flex min-h-12 items-center gap-3 rounded-2xl bg-surface-muted px-3">
            <Wrench className="size-5 shrink-0 text-accent" aria-hidden />
            <span className="flex-1 text-sm font-semibold text-ink">Maintenance ({s.maintenance.in_progress + s.maintenance.awaiting})</span>
            <span className="text-xs text-ink-muted">{s.maintenance.in_progress} in progress · {s.maintenance.awaiting} waiting</span>
          </Link>
        </Panel>
      </div>
      <div className="grid gap-4 lg:grid-cols-12">
        <Panel title="System health" icon={Network} className="lg:col-span-5"><HealthChain stages={healthChain(p.latest, p.incidents, now)} /></Panel>
        {s.communications && (
          <Panel title="Community communications" icon={MessageCircle} action={{ href: "/communications", label: "Inbox" }} className="lg:col-span-4">
            <CommsStats c={s.communications} />
          </Panel>
        )}
        <InsightsPanel items={insights(s, now)} onFocus={focus} className={s.communications ? "lg:col-span-3" : "lg:col-span-7"} />
      </div>
      <div className="grid gap-4 lg:grid-cols-12">
        <Panel title="Recent activity" icon={CircleCheck} action={{ href: "/security-audit", label: "View all" }} className="lg:col-span-5">
          <ActivityList rows={s.activity} now={now} />
        </Panel>
        <Panel title={`Assigned water systems (${s.systems.length})`} icon={Network} action={{ href: "/water-systems", label: "Water systems" }} className="lg:col-span-7">
          <SystemsList systems={s.systems} now={now} onFocus={focus} />
        </Panel>
      </div>
    </>
  );
}

function KeyRow({ icon: Icon, label, value, sub, href, muted = false }: {
  icon: LucideIcon; label: string; value: string; sub?: string; href: string; muted?: boolean;
}) {
  return (
    <li>
      <Link href={href} className="flex min-h-14 items-center gap-3 rounded-xl px-1 hover:bg-surface-muted">
        <Icon className="size-5 shrink-0 text-accent" aria-hidden />
        <span className="min-w-0 flex-1 text-sm text-ink">{label}{sub && <span className="block text-xs text-ink-muted">{sub}</span>}</span>
        <span className={cn("shrink-0 text-right", muted ? "text-sm text-ink-muted" : "text-xl font-semibold tabular-nums text-ink")}>{value}</span>
      </Link>
    </li>
  );
}

/** One water system in an administrator's focus ("System overview" mockup). The next action keeps Operator Home's actions. */
function SystemView({ s, b, now }: ViewProps) {
  const p = primary(s);
  const tank = p.value("tank_level");
  return (
    <>
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="min-w-0 space-y-4 lg:col-span-8">
          <SiteNextAction />
          <Panel title="Water system health" icon={Network}><HealthChain stages={healthChain(p.latest, p.incidents, now)} /></Panel>
        </div>
        <Panel title="Storage level" icon={Gauge} className="lg:col-span-4">
          <StorageGauge level={tank?.value ?? null} pctPerHour={p.storage?.pct_per_hour ?? null} readings={p.storage?.readings ?? 0} measuredAt={tank?.measured_at} now={now} />
          <SitePumpControl siteId={p.sys?.site_id} pumpOn={p.value("pump_running") ? p.value("pump_running")!.value >= 1 : null} />
        </Panel>
      </div>
      <SystemMap system={p.sys} />
      <div className="grid gap-4 lg:grid-cols-12">
        <Panel title="Water supply & consumption" icon={Droplets} action={{ href: "/reports", label: "Reports" }} className="lg:col-span-7"><SupplyChart supply={s.supply} consumedToday={b?.meters ? b.today_m3 : null} /></Panel>
        <section className={cn(panel, "min-w-0 lg:col-span-5")} aria-label="Key figures">
          <ul className="divide-y divide-line">
            <KeyRow icon={UserRound} label="Customers" value={b?.customers ? `${b.customers}` : "Not set up yet"} sub={b?.customers ? `${b.meters} meters · ${m3(b.today_m3)} used today` : undefined} href="/customers" muted={!b?.customers} />
            <KeyRow icon={Wallet} label="Revenue collected" value={b?.last_month ? kes(b.last_month.collected) : "Not set up yet"} sub={b?.last_month ? `${collectionRate(b.last_month.billed, b.last_month.collected) ?? 0}% of ${kes(b.last_month.billed)} billed · ${b.last_month.month}` : undefined} href="/billing" muted={!b?.last_month} />
            <KeyRow icon={Wrench} label="Active maintenance" value={`${s.maintenance.in_progress + s.maintenance.awaiting}`}
              sub={`${s.maintenance.in_progress} in progress · ${s.maintenance.awaiting} awaiting a technician`} href="/maintenance" />
            {s.communications && (
              <KeyRow icon={MessageCircle} label="Messages delivered" value={`${s.communications.delivered}`}
                sub={`${s.communications.awaiting_ack} awaiting a response`} href="/communications/delivery" />
            )}
            <KeyRow icon={Bell} label="Open alerts" value={`${s.incidents.active}`} href="/alerts" />
          </ul>
        </section>
      </div>
      <div className="grid gap-4 lg:grid-cols-12">
        <Panel title="Recent activity" icon={CircleCheck} action={{ href: "/security-audit", label: "View all" }} className="lg:col-span-7"><ActivityList rows={s.activity} now={now} /></Panel>
        <InsightsPanel items={insights(s, now)} className="lg:col-span-5" />
      </div>
    </>
  );
}

/** A site administrator's or committee member's own water system ("Dashboard" mockup). */
function SiteView({ s, b, now }: ViewProps) {
  const p = primary(s);
  const tank = p.value("tank_level");
  const meta = p.sys ? SITE_STATUS[p.sys.status] : null;
  return (
    <>
      <div className="grid gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
        <KpiTile icon={Droplets} label="Water system" value={meta?.label ?? "–"} sub={p.sys?.name} href="/water-systems" tone={meta?.tone ?? "info"} />
        <CustomersTile b={b} />
        <RevenueTile b={b} />
        <KpiTile icon={Wrench} label="Active maintenance" value={s.maintenance.in_progress + s.maintenance.awaiting}
          sub={`${s.maintenance.in_progress} in progress · ${s.maintenance.awaiting} waiting`} href="/maintenance" />
      </div>
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-5"><SiteNextAction /></div>
        <Panel title="Water system health" icon={Network} className="lg:col-span-7"><HealthChain stages={healthChain(p.latest, p.incidents, now)} /></Panel>
      </div>
      <SystemMap system={p.sys} />
      <div className="grid gap-4 lg:grid-cols-12">
        <Panel title="Water supply & consumption" icon={Droplets} action={{ href: "/reports", label: "View reports" }} className="lg:col-span-5"><SupplyChart supply={s.supply} consumedToday={b?.meters ? b.today_m3 : null} /></Panel>
        <Panel title="Storage level" icon={Gauge} className="lg:col-span-4">
          <StorageGauge level={tank?.value ?? null} pctPerHour={p.storage?.pct_per_hour ?? null} readings={p.storage?.readings ?? 0} measuredAt={tank?.measured_at} now={now} />
        </Panel>
        <Panel title="Pumps & solar" icon={Gauge} className="lg:col-span-3">
          <PumpSolar pump={p.value("pump_running")?.value} solar={p.value("solar_power")?.value} flow={p.value("flow_rate")?.value} />
          <SitePumpControl siteId={p.sys?.site_id} pumpOn={p.value("pump_running") ? p.value("pump_running")!.value >= 1 : null} />
        </Panel>
      </div>
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-4"><MetersTile b={b} /></div>
        {s.communications && (
          <Panel title="Communications" icon={MessageCircle} action={{ href: "/communications", label: "View inbox" }} className="lg:col-span-4"><CommsStats c={s.communications} /></Panel>
        )}
        <Panel title="Recent activity" icon={CircleCheck} action={{ href: "/security-audit", label: "View all" }} className={s.communications ? "lg:col-span-4" : "lg:col-span-8"}>
          <ActivityList rows={s.activity.slice(0, 4)} now={now} />
        </Panel>
      </div>
    </>
  );
}
