"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartColumn, Clock, Download, Droplets, Gauge, Leaf, ReceiptText, TriangleAlert } from "lucide-react";
import { AQUA, AQUA_INK, KpiTile, Panel } from "@/components/admin-dashboard/sections";
import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/eyebrow";
import { useAdminScope } from "@/lib/auth/admin-scope";
import { CUSTOMER_KINDS, collectionRate, kes, m3, month, type CustomerKind } from "@/lib/billing/format";
import { must, useLive } from "@/lib/comms/use-live";
import type { DashboardSummary } from "@/lib/dashboard/summary";
import { downloadCsv, nonRevenueWater, toCsv, weeklyTrend } from "@/lib/reports/csv";
import { getSupabase } from "@/lib/supabase/client";
import { cn } from "@/lib/cn";
import { useScopeSites } from "@/components/ops/use-scope-sites";

interface Consumption {
  days: number; total_m3: number; series: { day: string; m3: number }[];
  by_zone: { zone: string; m3: number; meters: number }[]; by_kind: { kind: CustomerKind | "unassigned"; m3: number }[];
}
interface IncidentReport {
  total: number; closed: number; open: number; needs_attention: number; mean_hours_to_acknowledge: number | null;
  mean_hours_to_restore: number | null; by_rule: { rule: string; count: number }[];
  leaks: number; water_lost_m3: number; leak_rate_m3_h: number | null; water_kept_m3: number; protective_stops: number;
  mean_minutes_to_alert: number | null; mean_minutes_to_protective_stop: number | null;
}
interface Report {
  supply: DashboardSummary["supply"] | null; consumption: Consumption | null; incidents: IncidentReport;
  /** Metered use in the last 7 days against the 7 days before, in percent (null without meters). */
  weeklyTrend: number | null;
  collections: { period: string; billed: number; collected: number; bills: number }[];
}
const PERIODS = [{ key: "7d", days: 7, label: "Last 7 days" }, { key: "30d", days: 30, label: "Last 30 days" }] as const;
const dayKey = (iso: string) => iso.slice(0, 10);
const minutes = (v: number | null) => (v == null ? "–" : v < 120 ? `${v} min` : `${Math.round(v / 6) / 10} h`);
const dayLabel = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString("en-KE", { day: "numeric", month: "short" });

/**
 * Reports & analytics (owner's brief 18 Dec 2026): water supplied against water metered at customers, non-revenue water,
 * consumption by zone and customer type, incident response times and collections, for the systems in scope and a
 * period kept in the URL. Every figure is computed in the database from recorded readings, incidents and bills; CSV
 * downloads contain exactly what is shown. County oversight sees supply and incidents only.
 */
export function Reports() {
  const scope = useAdminScope();
  const { data: sites } = useScopeSites();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const period = PERIODS.find((p) => p.key === params.get("range")) ?? PERIODS[1];
  const siteParam = params.get("site");
  const ids = (sites ?? []).map((s) => s.id).filter((id) => !siteParam || id === siteParam);
  const key = `${ids.join(",")}|${period.days}|${scope.org?.id ?? ""}`;
  const { data, failed, reload } = useLive<Report | null>(ids.length === 1 ? ids[0] : null, ["readings", "incidents", "meter_readings", "bills", "payments"], async () => {
    if (!ids.length) return null;
    const db = getSupabase()!;
    const one = siteParam ?? (scope.category === "super" || scope.org ? null : ids[0]);
    const [dash, cons, inc, bills, fortnight] = await Promise.all([
      db.rpc("dashboard_summary", { p_org: one ? null : (scope.org?.id ?? null), p_site: one, p_days: period.days }),
      db.rpc("consumption_report", { p_sites: ids, p_days: period.days }),
      db.rpc("incident_report", { p_sites: ids, p_days: period.days }),
      db.from("bills").select("period_start, amount_kes, paid_kes").in("site_id", ids).order("period_start", { ascending: false }).limit(5000),
      db.rpc("consumption_report", { p_sites: ids, p_days: 14 }),
    ]);
    const summary = must(dash) as DashboardSummary & { error?: string };
    const byPeriod = new Map<string, { period: string; billed: number; collected: number; bills: number }>();
    for (const b of must(bills) as { period_start: string; amount_kes: number; paid_kes: number }[]) {
      const row = byPeriod.get(b.period_start) ?? { period: b.period_start, billed: 0, collected: 0, bills: 0 };
      row.billed += Number(b.amount_kes); row.collected += Number(b.paid_kes); row.bills += 1;
      byPeriod.set(b.period_start, row);
    }
    return {
      supply: summary.error ? null : summary.supply,
      // Providers only: county oversight gets null, so anything without zones is treated as "not available".
      consumption: Array.isArray((must(cons) as Consumption | null)?.by_zone) ? (cons.data as Consumption) : null,
      incidents: must(inc) as IncidentReport,
      collections: [...byPeriod.values()].slice(0, 12),
      weeklyTrend: weeklyTrend(must(fortnight) as Consumption | null),
    };
  }, key);

  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (v) next.set(k, v); else next.delete(k);
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  };

  const supplied = data?.supply?.total_m3 ?? 0;
  const consumed = data?.consumption?.total_m3 ?? null;
  const nrw = consumed == null ? null : nonRevenueWater(supplied, consumed);
  const simulated = (sites ?? []).some((s) => ids.includes(s.id) && s.is_simulated);
  const chart = (() => {
    if (!data) return [];
    const map = new Map<string, { day: string; supplied: number | null; consumed: number | null }>();
    if (data.supply?.bucket === "day") for (const p of data.supply.series) map.set(dayKey(p.at), { day: dayKey(p.at), supplied: p.m3, consumed: null });
    for (const c of data.consumption?.series ?? []) {
      const row = map.get(c.day) ?? { day: c.day, supplied: null, consumed: null };
      row.consumed = c.m3;
      map.set(c.day, row);
    }
    return [...map.values()].sort((a, b) => a.day.localeCompare(b.day)).map((r) => ({ ...r, label: dayLabel(r.day) }));
  })();

  function exportAll() {
    const rows: (string | number | null)[][] = [
      ["Period", period.label, ""],
      ["Water supplied (m³)", supplied, "Flow readings at the intake"],
      ["Water metered at customers (m³)", consumed, "Smart meters"],
      ["Non-revenue water (%)", nrw, simulated ? "Demonstration: supply and meters are simulated independently" : ""],
      ...chart.map((c) => [`Day ${c.day}`, `supplied ${c.supplied ?? ""}`, `consumed ${c.consumed ?? ""}`]),
      ...(data?.consumption?.by_zone ?? []).map((z) => [`Zone ${z.zone} (m³)`, z.m3, `${z.meters} meters`]),
      ["Incidents", data?.incidents.total ?? 0, `${data?.incidents.closed ?? 0} closed`],
      ["Mean hours to restore water", data?.incidents.mean_hours_to_restore ?? null, ""],
      ["Suspected leaks", data?.incidents.leaks ?? 0, ""],
      ["Estimated water lost in leaks (m³)", data?.incidents.water_lost_m3 ?? 0, "Inlet minus outlet flow over time"],
      ["Estimated water kept by protective stops (m³)", data?.incidents.water_kept_m3 ?? 0, "Leak rate × hours the pump stayed off until restored"],
      ["Mean minutes from detection to first alert", data?.incidents.mean_minutes_to_alert ?? null, ""],
      ["Mean minutes from detection to pump stopped", data?.incidents.mean_minutes_to_protective_stop ?? null, "Controller confirmation"],
      ["Metered use, this week vs last (%)", data?.weeklyTrend ?? null, ""],
      ...(data?.incidents.by_rule ?? []).map((r) => [`Incidents: ${r.rule}`, r.count, ""]),
      ...(data?.collections ?? []).map((c) => [`Collections ${month(c.period)} (KSh)`, c.collected, `of ${c.billed} billed`]),
    ];
    downloadCsv(`aquasentinel-report-${period.key}-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(["Measure", "Value", "Note"], rows));
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>Services</Eyebrow>
          <h1 className="type-h1 mt-2">Reports &amp; analytics</h1>
        </div>
        <Button variant="primary" onClick={exportAll} disabled={!data}><Download className="size-4" aria-hidden />Download report (CSV)</Button>
      </header>

      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-full bg-surface-muted p-1" role="tablist" aria-label="Period">
          {PERIODS.map((p) => (
            <button key={p.key} role="tab" aria-selected={period.key === p.key} onClick={() => setParam("range", p.key === "30d" ? null : p.key)}
              className={cn("min-h-10 rounded-full px-5 text-sm font-medium", period.key === p.key ? "bg-surface text-ink shadow-sm" : "text-ink-muted")}>{p.label}</button>
          ))}
        </div>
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
          The report could not be loaded. <button onClick={() => void reload()} className="font-semibold text-accent hover:underline">Try again</button>
        </p>
      ) : !data ? (
        <div className="h-64 animate-pulse rounded-2xl bg-surface-muted" aria-label="Loading" />
      ) : (
        <>
          <div className="grid gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
            <KpiTile icon={Droplets} label="Water supplied" value={m3(supplied)} sub="Flow readings at the intake" href="/water-systems" />
            <KpiTile icon={Gauge} label="Metered at customers" value={consumed == null ? "–" : m3(consumed)} sub={consumed == null ? "Not part of county oversight" : data.weeklyTrend == null ? "Smart meters" : `Smart meters · ${data.weeklyTrend > 0 ? "+" : ""}${data.weeklyTrend}% this week vs last`} href="/smart-meters" />
            <KpiTile icon={ChartColumn} label="Non-revenue water" value={nrw == null ? "–" : `${nrw}%`}
              sub={nrw == null ? (consumed == null ? "Needs customer meters" : "Metered use exceeds measured supply") : "Supplied but not metered"} href="/reports" tone={nrw != null && nrw > 30 ? "warn" : "info"} />
            <KpiTile icon={Clock} label="Time to restore water" value={data.incidents.mean_hours_to_restore == null ? "–" : `${data.incidents.mean_hours_to_restore} h`}
              sub={`${data.incidents.total} incidents · ${data.incidents.closed} closed`} href="/alerts" />
          </div>
          {simulated && nrw != null && (
            <p className="text-xs text-ink-muted">On the demonstration water system, intake flow and customer meters are simulated separately, so non-revenue water here shows how the figure is calculated, not a measured loss.</p>
          )}

          <Panel title="Water supplied and metered, by day" icon={ChartColumn}>
            <div className="h-64" role="img" aria-label={`Water supplied ${m3(supplied)} and metered ${consumed == null ? "not available" : m3(consumed)} over ${period.label.toLowerCase()}`}>
              {chart.length === 0 ? <p className="grid h-full place-items-center text-sm text-ink-muted">No readings in this period.</p> : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chart} margin={{ top: 4, right: 4, bottom: 0, left: -8 }}>
                    <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" tick={{ fill: "var(--ink-subtle)", fontSize: 12 }} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={8} />
                    <YAxis tick={{ fill: "var(--ink-subtle)", fontSize: 12 }} tickLine={false} axisLine={false} width={48} />
                    <Tooltip formatter={(v) => (v == null ? "No readings" : `${v} m³`)} cursor={false} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="supplied" name="Supplied" fill={AQUA_INK} radius={[4, 4, 0, 0]} maxBarSize={20} isAnimationActive={false} />
                    {consumed != null && <Bar dataKey="consumed" name="Metered at customers" fill={AQUA} radius={[4, 4, 0, 0]} maxBarSize={20} isAnimationActive={false} />}
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </Panel>

          <Panel title="Water conservation and response" icon={Leaf} action={{ href: "/alerts", label: "Incidents" }}>
            <dl className="grid gap-4 text-sm min-[420px]:grid-cols-2 lg:grid-cols-5">
              <div><dt className="text-xs text-ink-subtle">Suspected leaks detected</dt><dd className="text-xl font-semibold tabular-nums">{data.incidents.leaks}</dd></div>
              <div><dt className="text-xs text-ink-subtle">Estimated water lost</dt><dd className="text-xl font-semibold tabular-nums">{m3(data.incidents.water_lost_m3)}</dd>
                <dd className="text-xs text-ink-muted">Pumped in minus arrived{data.incidents.leak_rate_m3_h == null ? "" : ` · ${data.incidents.leak_rate_m3_h} m³/h while leaking`}</dd></div>
              <div><dt className="text-xs text-ink-subtle">Estimated water kept</dt><dd className="text-xl font-semibold tabular-nums text-ok">{m3(data.incidents.water_kept_m3)}</dd>
                <dd className="text-xs text-ink-muted">{data.incidents.protective_stops} protective pump {data.incidents.protective_stops === 1 ? "stop" : "stops"} × the leak rate while the pump stayed off</dd></div>
              <div><dt className="text-xs text-ink-subtle">Detection to first alert</dt><dd className="text-xl font-semibold tabular-nums">{minutes(data.incidents.mean_minutes_to_alert)}</dd>
                <dd className="text-xs text-ink-muted">In the app, by SMS and push</dd></div>
              <div><dt className="text-xs text-ink-subtle">Detection to pump stopped</dt><dd className="text-xl font-semibold tabular-nums">{minutes(data.incidents.mean_minutes_to_protective_stop)}</dd>
                <dd className="text-xs text-ink-muted">Confirmed by the local controller</dd></div>
            </dl>
            <p className="mt-3 text-xs text-ink-muted">
              Estimates from recorded flow readings and controller confirmations{simulated ? "; on the demonstration water system the readings and the controller are simulated" : ""}. Water kept assumes the leak would have continued at its measured rate while the pump ran.
            </p>
          </Panel>

          <div className="grid gap-4 lg:grid-cols-3">
            <Panel title="Consumption by zone" icon={Gauge}>
              {!data.consumption ? <p className="text-sm text-ink-muted">Customer meters are not part of county oversight.</p>
                : data.consumption.by_zone.length === 0 ? <p className="text-sm text-ink-muted">No meters yet.</p> : (
                  <table className="w-full text-sm"><tbody>
                    {data.consumption.by_zone.map((z) => (
                      <tr key={z.zone} className="border-b border-line last:border-0"><td className="py-2">{z.zone}<span className="block text-xs text-ink-muted">{z.meters} meters</span></td><td className="py-2 text-right tabular-nums">{m3(z.m3)}</td></tr>
                    ))}
                    {data.consumption.by_kind.length > 1 && data.consumption.by_kind.map((k) => (
                      <tr key={k.kind} className="text-ink-muted"><td className="py-1 text-xs">{k.kind === "unassigned" ? "Not assigned" : CUSTOMER_KINDS[k.kind]}</td><td className="py-1 text-right text-xs tabular-nums">{m3(k.m3)}</td></tr>
                    ))}
                  </tbody></table>
                )}
            </Panel>
            <Panel title="Incidents" icon={TriangleAlert} action={{ href: "/alerts", label: "View all" }}>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div><dt className="text-xs text-ink-subtle">Reported</dt><dd className="text-xl font-semibold tabular-nums">{data.incidents.total}</dd></div>
                <div><dt className="text-xs text-ink-subtle">Needed attention</dt><dd className="text-xl font-semibold tabular-nums">{data.incidents.needs_attention}</dd></div>
                <div><dt className="text-xs text-ink-subtle">Mean time to acknowledge</dt><dd className="font-semibold tabular-nums">{data.incidents.mean_hours_to_acknowledge == null ? "–" : `${data.incidents.mean_hours_to_acknowledge} h`}</dd></div>
                <div><dt className="text-xs text-ink-subtle">Mean time to restore</dt><dd className="font-semibold tabular-nums">{data.incidents.mean_hours_to_restore == null ? "–" : `${data.incidents.mean_hours_to_restore} h`}</dd></div>
              </dl>
              {data.incidents.by_rule.length > 0 && (
                <ul className="mt-3 divide-y divide-line text-sm">
                  {data.incidents.by_rule.map((r) => <li key={r.rule} className="flex justify-between gap-3 py-1.5"><span className="min-w-0 truncate">{r.rule}</span><span className="tabular-nums">{r.count}</span></li>)}
                </ul>
              )}
            </Panel>
            <Panel title="Collections" icon={ReceiptText} action={{ href: "/billing", label: "Billing" }}>
              {data.collections.length === 0 ? <p className="text-sm text-ink-muted">{data.consumption ? "No bills yet." : "Billing is not part of county oversight."}</p> : (
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-ink-subtle"><th className="py-1 font-medium">Month</th><th className="py-1 text-right font-medium">Collected</th><th className="py-1 text-right font-medium">Rate</th></tr></thead>
                  <tbody>{data.collections.map((c) => (
                    <tr key={c.period} className="border-t border-line"><td className="py-2">{month(c.period)}<span className="block text-xs text-ink-muted">{kes(c.billed)} billed</span></td>
                      <td className="py-2 text-right tabular-nums">{kes(c.collected)}</td><td className="py-2 text-right tabular-nums">{collectionRate(c.billed, c.collected) ?? 0}%</td></tr>
                  ))}</tbody>
                </table>
              )}
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
