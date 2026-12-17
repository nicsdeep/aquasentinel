"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChevronRight, Droplets, Gauge, Search, TriangleAlert, WifiOff } from "lucide-react";
import { AQUA_INK, KpiTile } from "@/components/admin-dashboard/sections";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/eyebrow";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { must, useLive } from "@/lib/comms/use-live";
import { CUSTOMER_KINDS, USAGE_STATUS, dailyUse, m3, type CustomerKind, type UsageStatus } from "@/lib/billing/format";
import { getSupabase } from "@/lib/supabase/client";
import { useCanManage, useScopeSites } from "@/components/ops/use-scope-sites";

interface MeterRow {
  meter_id: string; site_id: string; serial: string; meter_status: "active" | "faulty" | "removed"; customer_id: string | null;
  customer: string | null; account_no: string | null; zone: string | null; kind: CustomerKind | null; latest_m3: number | null;
  latest_at: string | null; today_m3: number; avg_daily_m3: number; usage_status: UsageStatus;
}
const SOURCE: Record<string, string> = { simulated: "Simulated meter (demonstration)", manual: "Read by staff", device: "Meter device" };

/**
 * Smart meters (owner's brief 18 Dec 2026): every meter with its latest reading, today's use, its 7-day daily average
 * and a deterministic status ("Higher than usual" above twice the average). Each reading keeps its source; on the
 * demonstration site the meters are simulated and say so in the meter's details. Live through Realtime.
 */
export function SmartMeters() {
  const { data: sites } = useScopeSites();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const siteParam = params.get("site");
  const ids = (sites ?? []).map((s) => s.id).filter((id) => !siteParam || id === siteParam);
  const key = ids.join(",");
  const { data, failed, reload } = useLive<MeterRow[]>(ids.length === 1 ? ids[0] : null, ["meter_readings", "meters", "customers"], async () => {
    if (!key) return [];
    return must(await getSupabase()!.from("meter_status").select("*").in("site_id", key.split(",")).order("serial")) as MeterRow[];
  }, key);
  const [query, setQuery] = useState("");
  const status = params.get("status");
  const open = params.get("meter");
  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (v) next.set(k, v); else next.delete(k);
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  };
  const q = query.trim().toLowerCase();
  const rows = (data ?? []).filter((m) => (!status || m.usage_status === status)
    && (!q || m.serial.toLowerCase().includes(q) || (m.customer ?? "").toLowerCase().includes(q) || (m.zone ?? "").toLowerCase().includes(q)));
  const today = (data ?? []).reduce((a, m) => a + Number(m.today_m3), 0);
  const higher = (data ?? []).filter((m) => m.usage_status === "higher").length;
  const silent = (data ?? []).filter((m) => m.usage_status === "no_data").length;
  const selected = (data ?? []).find((m) => m.meter_id === open) ?? null;

  return (
    <div className="space-y-6">
      <header>
        <Eyebrow>Operations</Eyebrow>
        <h1 className="type-h1 mt-2">Smart meters</h1>
      </header>

      {data && (
        <div className="grid gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
          <KpiTile icon={Gauge} label="Active meters" value={data.filter((m) => m.meter_status === "active").length} sub={`${data.length} registered`} href="/smart-meters" />
          <KpiTile icon={Droplets} label="Water used today" value={m3(Math.round(today * 10) / 10)} sub="Since midnight, all meters" href="/smart-meters" />
          <KpiTile icon={TriangleAlert} label="Higher than usual" value={higher} sub="Over twice the 7-day average" href="/smart-meters?status=higher" tone={higher ? "warn" : "ok"} />
          <KpiTile icon={WifiOff} label="No recent reading" value={silent} sub="Nothing in the last 24 hours" href="/smart-meters?status=no_data" tone={silent ? "warn" : "ok"} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-0 flex-1 basis-60">
          <span className="sr-only">Search meters</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-subtle" aria-hidden />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by meter, customer or zone"
            className="min-h-11 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-sm" />
        </label>
        <label>
          <span className="sr-only">Status</span>
          <select className="min-h-11 rounded-xl border border-line bg-surface px-3 text-sm" value={status ?? ""} onChange={(e) => setParam("status", e.target.value || null)}>
            <option value="">All statuses</option>
            {Object.entries(USAGE_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </label>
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
          Meters could not be loaded. <button onClick={() => void reload()} className="font-semibold text-accent hover:underline">Try again</button>
        </p>
      ) : !data ? (
        <div className="h-48 animate-pulse rounded-2xl bg-surface-muted" aria-label="Loading" />
      ) : data.length === 0 ? (
        <p className="rounded-2xl border border-line bg-surface p-5 text-sm text-ink-muted">No meters yet. A meter is added with its customer (Customers → Add customer).</p>
      ) : (
        <section aria-label="Meters" className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          {rows.length === 0 ? <p className="px-5 py-4 text-sm text-ink-muted">No meter matches.</p> : (
            <table className="w-full text-sm">
              <thead><tr className="border-b border-line text-left text-xs text-ink-subtle">
                <th className="px-5 py-2.5 font-medium">Meter</th>
                <th className="hidden px-2 py-2.5 font-medium md:table-cell">Customer</th>
                <th className="hidden px-2 py-2.5 text-right font-medium lg:table-cell">Reading</th>
                <th className="px-2 py-2.5 text-right font-medium">Today</th>
                <th className="hidden px-2 py-2.5 text-right font-medium sm:table-cell">Daily average</th>
                <th className="px-2 py-2.5 font-medium">Status</th>
                <th className="w-8 px-2"><span className="sr-only">Open</span></th>
              </tr></thead>
              <tbody>
                {rows.map((m) => (
                  <tr key={m.meter_id} className="cursor-pointer border-b border-line last:border-0 hover:bg-surface-muted/60" onClick={() => setParam("meter", m.meter_id)}>
                    <td className="px-5 py-3">
                      <button type="button" className="font-medium tabular-nums text-ink hover:underline" onClick={(e) => { e.stopPropagation(); setParam("meter", m.meter_id); }}>{m.serial}</button>
                      <span className="block text-xs text-ink-muted md:hidden">{m.customer ?? "Not assigned"}</span>
                    </td>
                    <td className="hidden px-2 py-3 md:table-cell"><span className="text-ink">{m.customer ?? "Not assigned"}</span>{m.zone && <span className="block text-xs text-ink-muted">{m.zone}</span>}</td>
                    <td className="hidden px-2 py-3 text-right tabular-nums text-ink-muted lg:table-cell">{m3(m.latest_m3)}</td>
                    <td className="px-2 py-3 text-right tabular-nums text-ink">{m3(m.today_m3)}</td>
                    <td className="hidden px-2 py-3 text-right tabular-nums text-ink-muted sm:table-cell">{m3(m.avg_daily_m3)}</td>
                    <td className="px-2 py-3"><Badge tone={USAGE_STATUS[m.usage_status].tone}>{USAGE_STATUS[m.usage_status].label}</Badge></td>
                    <td className="px-2 py-3 text-ink-subtle"><ChevronRight className="size-4" aria-hidden /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      <Sheet open={!!selected} onClose={() => setParam("meter", null)} title={selected ? `Meter ${selected.serial}` : "Meter"}>
        {selected && <MeterDetail meter={selected} />}
      </Sheet>
    </div>
  );
}

function MeterDetail({ meter }: { meter: MeterRow }) {
  const canManage = useCanManage();
  const { notify } = useToast();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  /** Set when the database finds the typed reading unusually high: the figures to show, and the confirmation. */
  const [high, setHigh] = useState<{ used_m3: number; normal_m3_day: number; value: string } | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [reason, setReason] = useState("");
  const { data } = useLive<{ reading_m3: number; read_at: string; source: string }[]>(meter.site_id, ["meter_readings"], async () => {
    const since = new Date(Date.now() - 15 * 864e5).toISOString();
    return must(await getSupabase()!.from("meter_readings").select("reading_m3, read_at, source").eq("meter_id", meter.meter_id)
      .gte("read_at", since).order("read_at", { ascending: true }).limit(2000)) as { reading_m3: number; read_at: string; source: string }[];
  }, meter.meter_id);
  const days = data ? dailyUse(data, 14) : [];
  const last = data?.at(-1);

  const confirming = !!high && high.value === value;
  async function record() {
    if (confirming && (!confirmed || reason.trim().length < 5)) return;
    setBusy(true);
    const { data: r, error } = await getSupabase()!.rpc("meter_reading_record", {
      p_meter: meter.meter_id, p_reading: Number(value), p_confirm_reason: confirming ? reason.trim() : null,
    });
    setBusy(false);
    if (error) return notify("error", "Could not reach the server. Try again.");
    const res = r as { result: string; used_m3?: number; normal_m3_day?: number };
    if (res.result === "unusually_high") {
      setHigh({ used_m3: res.used_m3 ?? 0, normal_m3_day: res.normal_m3_day ?? 0, value });
      setConfirmed(false);
      setReason("");
      return;
    }
    if (res.result === "reading_lower_than_last") return notify("error", "The reading is lower than the last one. Check the meter and try again.");
    if (res.result === "invalid_reading") return notify("error", "Enter the number shown on the meter, in m³.");
    if (res.result !== "ok") return notify("error", "You cannot record readings on this water system.");
    notify("success", "Reading recorded.");
    setValue("");
    setHigh(null);
  }

  return (
    <div className="space-y-5 text-sm">
      <dl className="grid grid-cols-2 gap-3">
        <div><dt className="text-xs text-ink-subtle">Customer</dt><dd className="font-medium">{meter.customer ?? "Not assigned"}</dd></div>
        <div><dt className="text-xs text-ink-subtle">Type · zone</dt><dd className="font-medium">{meter.kind ? CUSTOMER_KINDS[meter.kind] : "–"} · {meter.zone ?? "–"}</dd></div>
        <div><dt className="text-xs text-ink-subtle">Latest reading</dt><dd className="font-medium tabular-nums">{m3(meter.latest_m3)}</dd></div>
        <div><dt className="text-xs text-ink-subtle">Status</dt><dd><Badge tone={USAGE_STATUS[meter.usage_status].tone}>{USAGE_STATUS[meter.usage_status].label}</Badge></dd></div>
        <div className="col-span-2"><dt className="text-xs text-ink-subtle">Data source</dt>
          <dd className="font-medium">{last ? `${SOURCE[last.source] ?? last.source} · ${new Date(last.read_at).toLocaleString("en-KE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : "No readings yet"}</dd></div>
      </dl>
      <section aria-label="Daily use, last 14 days">
        <h3 className="font-semibold">Daily use, last 14 days</h3>
        <div className="mt-2 h-48" role="img" aria-label={`Daily use; today ${m3(meter.today_m3)}, average ${m3(meter.avg_daily_m3)} a day`}>
          {!data ? <div className="h-full animate-pulse rounded-xl bg-surface-muted" /> : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={days} margin={{ top: 4, right: 4, bottom: 0, left: -16 }}>
                <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="day" tick={{ fill: "var(--ink-subtle)", fontSize: 11 }} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={8} />
                <YAxis tick={{ fill: "var(--ink-subtle)", fontSize: 11 }} tickLine={false} axisLine={false} width={44} />
                <Tooltip formatter={(v) => (v == null ? "No readings" : `${v} m³`)} cursor={false} />
                <Bar dataKey="m3" name="Used" fill={AQUA_INK} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
        <p className="mt-1 text-xs text-ink-muted">Today so far: {m3(meter.today_m3)} · 7-day average: {m3(meter.avg_daily_m3)} a day.</p>
      </section>
      {canManage(meter.site_id) && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void record(); }}>
          <label className="min-w-0 flex-1 text-sm font-medium">Record a reading (m³)
            <input className="mt-1 block w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-base tabular-nums" inputMode="decimal" type="number" step="0.001" min="0"
              value={value} onChange={(e) => setValue(e.target.value)} required />
          </label>
          <Button type="submit" variant="secondary" loading={busy} disabled={confirming && (!confirmed || reason.trim().length < 5)}>
            {confirming ? "Record anyway" : "Record"}
          </Button>
          {confirming && high && (
            <div role="alert" className="w-full rounded-xl border border-warn/30 bg-warn-soft p-3 text-sm">
              <p className="flex gap-2 font-medium text-ink"><TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
                This reading means {m3(high.used_m3)} used since the last reading. This meter normally uses about {m3(high.normal_m3_day)} a day. Please check the reading.</p>
              <label className="mt-3 flex items-start gap-2">
                <input type="checkbox" className="mt-1 size-4" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
                <span>I have checked, this reading is correct</span>
              </label>
              <label className="mt-2 block font-medium">Reason (recorded in the audit log)
                <input className="mt-1 block w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-base font-normal" value={reason}
                  onChange={(e) => setReason(e.target.value)} placeholder="For example: burst pipe at the customer's home" maxLength={300} />
              </label>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
