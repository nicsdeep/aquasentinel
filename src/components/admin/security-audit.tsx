"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Activity, ChevronRight, Download, MessageCircle, Search, ShieldCheck, UserCog } from "lucide-react";
import { KpiTile } from "@/components/admin-dashboard/sections";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/eyebrow";
import { useSession } from "@/lib/auth/session";
import { must, useLive } from "@/lib/comms/use-live";
import { activityHref, activityLabel } from "@/lib/dashboard/summary";
import { downloadCsv, toCsv } from "@/lib/reports/csv";
import { getSupabase } from "@/lib/supabase/client";

interface Overview {
  events_24h: number; by_channel: Record<string, number>; sensitive_7d: number; accounts: Record<string, number>;
  drift: number; sms_failed_7d: number; admins: number;
}
interface AuditRow {
  id: number; occurred_at: string; actor_id: string | null; channel: string; site_id: string | null; entity: string; entity_id: string | null;
  action: string; details: Record<string, unknown>; profiles: { full_name: string | null } | null; sites: { name: string } | null;
}
const CHANNEL: Record<string, string> = { web: "Web", sms: "SMS", system: "System", device: "Device" };
const PAGE = 50;
const when = (iso: string) => new Date(iso).toLocaleString("en-KE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
/** Short, non-personal summary of an audit entry's details (references and names of things, never numbers or messages). */
function summary(r: AuditRow): string {
  const d = r.details ?? {};
  const pick = ["reference", "name", "rule", "bill", "number", "title", "month", "receipt", "kind", "role", "status", "to_status"]
    .map((k) => (typeof d[k] === "string" || typeof d[k] === "number" ? String(d[k]) : null)).filter(Boolean);
  return pick.slice(0, 3).join(" · ");
}

/**
 * Security & audit (Super administrator only; the database refuses everyone else): the append-only audit log with
 * filters and CSV export, recent activity by channel, sensitive changes, account states, identity drift (repaired
 * when Users opens) and failed messages. Live through Realtime.
 */
export function SecurityAudit() {
  const session = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const action = params.get("action");
  const channel = params.get("channel");
  const admin = session.status === "signed_in" && !!session.profile?.isPlatformAdmin;
  const { data, failed, reload } = useLive<{ overview: Overview | null; rows: AuditRow[]; actions: string[] } | null>(null, ["audit_log"], async () => {
    if (!admin) return null;
    const db = getSupabase()!;
    let q = db.from("audit_log").select("id, occurred_at, actor_id, channel, site_id, entity, entity_id, action, details, profiles(full_name), sites(name)")
      .order("occurred_at", { ascending: false }).limit(limit);
    if (action) q = q.eq("action", action);
    if (channel) q = q.eq("channel", channel as "web");
    const [o, rows, acts] = await Promise.all([
      db.rpc("security_overview"),
      q,
      db.from("audit_log").select("action").order("occurred_at", { ascending: false }).limit(2000),
    ]);
    return {
      overview: must(o) as Overview | null,
      rows: must(rows) as unknown as AuditRow[],
      actions: [...new Set((must(acts) as { action: string }[]).map((a) => a.action))].sort(),
    };
  }, `${admin}|${action}|${channel}|${limit}`);

  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (v) next.set(k, v); else next.delete(k);
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  };
  if (session.status === "signed_in" && !admin) {
    return <p className="rounded-2xl border border-line bg-surface p-5 text-sm text-ink-muted">Security & audit is for the Super administrator.</p>;
  }
  const q = query.trim().toLowerCase();
  const rows = (data?.rows ?? []).filter((r) => !q || activityLabel(r.action).toLowerCase().includes(q) || (r.profiles?.full_name ?? "").toLowerCase().includes(q)
    || summary(r).toLowerCase().includes(q) || (r.sites?.name ?? "").toLowerCase().includes(q));
  const o = data?.overview;

  function exportCsv() {
    downloadCsv(`aquasentinel-audit-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(
      ["Time", "Action", "By", "Channel", "Water system", "Entity", "Summary"],
      rows.map((r) => [r.occurred_at, activityLabel(r.action), r.profiles?.full_name ?? (r.actor_id ? "Person" : "System"), CHANNEL[r.channel] ?? r.channel, r.sites?.name ?? "", r.entity, summary(r)]),
    ));
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>Administration</Eyebrow>
          <h1 className="type-h1 mt-2">Security &amp; audit</h1>
        </div>
        <Button variant="primary" onClick={exportCsv} disabled={!rows.length}><Download className="size-4" aria-hidden />Export audit log (CSV)</Button>
      </header>

      {o && (
        <div className="grid gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
          <KpiTile icon={Activity} label="Recorded actions, 24 hours" value={o.events_24h}
            sub={Object.entries(o.by_channel).map(([k, v]) => `${CHANNEL[k] ?? k} ${v}`).join(" · ") + " (7 days)"} href="/security-audit" />
          <KpiTile icon={ShieldCheck} label="Sensitive changes, 7 days" value={o.sensitive_7d} sub="Roles, accounts, tariffs, thresholds, locations, pump requests" href="/security-audit" />
          <KpiTile icon={UserCog} label="Identity checks" value={o.drift ? `${o.drift} to repair` : "In step"} sub={`${o.accounts.active ?? 0} active accounts · ${o.admins} Super administrator${o.admins === 1 ? "" : "s"}`}
            href="/users" tone={o.drift ? "warn" : "ok"} />
          <KpiTile icon={MessageCircle} label="Failed SMS, 7 days" value={o.sms_failed_7d} sub="See Delivery history to send again" href="/communications/delivery" tone={o.sms_failed_7d ? "warn" : "ok"} />
        </div>
      )}
      {o && o.drift > 0 && (
        <p className="text-sm text-ink-muted">Identity details differ between AquaSentinel and sign-in for {o.drift} item{o.drift === 1 ? "" : "s"}. Opening <Link href="/users" className="font-semibold text-accent hover:underline">Users</Link> repairs names and account bans automatically; accounts on no site are shown there.</p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-0 flex-1 basis-60">
          <span className="sr-only">Search the audit log</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-subtle" aria-hidden />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by action, person, water system or reference"
            className="min-h-11 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-sm" />
        </label>
        <label>
          <span className="sr-only">Action</span>
          <select className="min-h-11 max-w-[14rem] rounded-xl border border-line bg-surface px-3 text-sm" value={action ?? ""} onChange={(e) => setParam("action", e.target.value || null)}>
            <option value="">All actions</option>
            {(data?.actions ?? []).map((a) => <option key={a} value={a}>{activityLabel(a)}</option>)}
          </select>
        </label>
        <label>
          <span className="sr-only">Channel</span>
          <select className="min-h-11 rounded-xl border border-line bg-surface px-3 text-sm" value={channel ?? ""} onChange={(e) => setParam("channel", e.target.value || null)}>
            <option value="">All channels</option>
            {Object.entries(CHANNEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
      </div>

      {failed && !data ? (
        <p role="alert" className="rounded-2xl border border-line bg-surface p-5 text-sm text-ink-muted">
          The audit log could not be loaded. <button onClick={() => void reload()} className="font-semibold text-accent hover:underline">Try again</button>
        </p>
      ) : !data ? (
        <div className="h-64 animate-pulse rounded-2xl bg-surface-muted" aria-label="Loading" />
      ) : (
        <section aria-label="Audit log" className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          {rows.length === 0 ? <p className="px-5 py-4 text-sm text-ink-muted">No recorded action matches.</p> : (
            <ul className="divide-y divide-line">
              {rows.map((r) => (
                <li key={r.id}>
                  <Link href={activityHref({ ...r, id: String(r.id), actor: null })} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm hover:bg-surface-muted/60">
                    <span className="w-28 shrink-0 tabular-nums text-ink-muted">{when(r.occurred_at)}</span>
                    <span className="min-w-0 flex-1 basis-56">
                      <span className="font-medium text-ink">{activityLabel(r.action)}</span>
                      <span className="block truncate text-xs text-ink-muted">{[summary(r), r.sites?.name].filter(Boolean).join(" · ") || r.entity}</span>
                    </span>
                    <span className="text-ink-muted">{r.profiles?.full_name ?? (r.actor_id ? "Person" : "System")}</span>
                    <Badge tone="off">{CHANNEL[r.channel] ?? r.channel}</Badge>
                    <ChevronRight className="size-4 text-ink-subtle" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {data.rows.length >= limit && (
            <div className="border-t border-line px-5 py-2"><Button variant="ghost" onClick={() => setLimit(limit + PAGE)}>Show older actions</Button></div>
          )}
        </section>
      )}
      <p className="text-xs text-ink-muted">The audit log is append-only: entries cannot be changed or deleted from the app. Times are shown in your device&apos;s time zone.</p>
    </div>
  );
}
