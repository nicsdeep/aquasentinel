"use client";

import Link from "next/link";
import { Building2, ChevronRight, MapPin, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PERSPECTIVE_LABEL, useAdminScope } from "@/lib/auth/admin-scope";
import { must, useLive } from "@/lib/comms/use-live";
import { formatAge, secondsSince } from "@/lib/format";
import { SITE_STATUS, TONE_CLASSES, isSiteStatus, type SiteStatus } from "@/lib/status";
import { getSupabase } from "@/lib/supabase/client";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/cn";

interface SystemRow {
  site_id: string;
  name: string;
  location: string;
  status: SiteStatus;
  active_incidents: number;
  last_reading_at: string | null;
}
interface ScopeOrgRow {
  id: string;
  kind: "county" | "company" | "committee";
  name: string;
  site_count: number;
}
interface DashboardData {
  systems: SystemRow[];
  organisations: ScopeOrgRow[];
}

const ORDER: SiteStatus[] = ["needs_attention", "warning", "offline", "normal"];
const KIND_LABEL: Record<ScopeOrgRow["kind"], string> = { county: "Counties", company: "Water companies", committee: "Water committees" };

/**
 * The one administrator dashboard (Unified administration, 17 Dec 2026). Every administrator category uses this
 * component; what it shows comes from the scope (platform or organisation) and the database, which limits every read by
 * RLS. Choosing a water system focuses it: the dashboard then shows that system.
 */
export function AdminDashboard() {
  const scope = useAdminScope();
  const now = useNow();
  const platform = scope.category === "super";
  const orgId = scope.org?.id ?? null;
  const { data, failed, reload } = useLive<DashboardData>(
    null,
    ["incidents", "readings", "organisation_sites", "organisations"],
    async () => {
      const db = getSupabase()!;
      const sites = must<{ id: string }[]>(await db.rpc("scope_sites", { p_org: platform ? null : orgId }));
      const ids = sites.map((s) => s.id);
      const [status, orgs] = await Promise.all([
        ids.length
          ? db.from("site_status").select("site_id, name, location, status, active_incidents, last_reading_at").in("site_id", ids)
          : Promise.resolve({ data: [], error: null }),
        platform ? db.rpc("admin_scopes") : Promise.resolve({ data: [], error: null }),
      ]);
      const systems = must<SystemRow[]>(status).filter((r) => isSiteStatus(r.status));
      systems.sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.name.localeCompare(b.name));
      return { systems, organisations: must<ScopeOrgRow[]>(orgs) };
    },
  );

  const title = platform ? "Platform overview" : (scope.org?.name ?? "Overview");
  const attention = data?.systems.filter((s) => s.status === "needs_attention" || s.status === "warning").length ?? 0;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <p className="text-sm font-medium text-accent">{scope.category ? PERSPECTIVE_LABEL[scope.category] : ""}</p>
        <h1 className="mt-1 font-serif text-[clamp(30px,3.4vw,44px)] leading-[1.05] tracking-[-0.02em] text-ink">{title}</h1>
        {data && (
          <p className="mt-2 text-[15px] text-ink-muted">
            {data.systems.length} {data.systems.length === 1 ? "water system" : "water systems"}
            {data.systems.length > 0 && ` · ${attention ? `${attention} need${attention === 1 ? "s" : ""} attention` : "none need attention"}`}
          </p>
        )}
      </div>

      {failed && !data && (
        <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center" role="alert">
          <p className="flex-1 text-sm font-medium text-crit">The dashboard could not load. Check your connection.</p>
          <Button variant="secondary" onClick={() => void reload()}>
            <RefreshCw className="size-4" aria-hidden /> Try again
          </Button>
        </Card>
      )}

      <section aria-labelledby="systems-h" className="rounded-3xl border border-line bg-surface p-5 shadow-card md:p-6">
        <h2 id="systems-h" className="text-lg font-semibold text-ink">Water systems</h2>
        {!data && !failed && (
          <div className="mt-4 space-y-2" aria-label="Loading">
            {[0, 1].map((i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-surface-muted" />)}
          </div>
        )}
        {data && data.systems.length === 0 && (
          <p className="mt-3 text-sm text-ink-muted">
            No water systems are linked yet.
            {platform && (
              <Link href="/organisations" className="ml-1 font-semibold text-accent hover:underline">Link one in Organisations</Link>
            )}
          </p>
        )}
        {data && data.systems.length > 0 && (
          <ul className="mt-3 divide-y divide-line">
            {data.systems.map((s) => {
              const meta = SITE_STATUS[s.status];
              const Icon = meta.icon;
              return (
                <li key={s.site_id}>
                  <button type="button" onClick={() => scope.focusSite(s.site_id)}
                    className="flex min-h-16 w-full items-center gap-3 rounded-xl px-2 py-3 text-left hover:bg-surface-muted">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-info-soft text-accent"><MapPin className="size-5" aria-hidden /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-ink">{s.name}</span>
                      <span className="block text-sm text-ink-muted sm:truncate">
                        {s.location} · {s.active_incidents} open {s.active_incidents === 1 ? "alert" : "alerts"} · updated {formatAge(secondsSince(s.last_reading_at, now))}
                      </span>
                    </span>
                    <span className={cn("hidden shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold sm:inline-flex", TONE_CLASSES[meta.tone])}>
                      <Icon className="size-3.5" aria-hidden /> {meta.label}
                    </span>
                    <span className={cn("grid size-8 shrink-0 place-items-center rounded-full sm:hidden", TONE_CLASSES[meta.tone])} title={meta.label}>
                      <Icon className="size-4" aria-hidden /><span className="sr-only">{meta.label}</span>
                    </span>
                    <ChevronRight className="size-5 shrink-0 text-ink-subtle" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {platform && data && (
        <section aria-labelledby="orgs-h" className="rounded-3xl border border-line bg-surface p-5 shadow-card md:p-6">
          <div className="flex items-center gap-3">
            <h2 id="orgs-h" className="flex-1 text-lg font-semibold text-ink">Organisations</h2>
            <Link href="/organisations" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent hover:underline">
              Manage <ChevronRight className="size-4" aria-hidden />
            </Link>
          </div>
          <ul className="mt-3 grid gap-3 sm:grid-cols-3">
            {(Object.keys(KIND_LABEL) as ScopeOrgRow["kind"][]).map((k) => {
              const rows = data.organisations.filter((o) => o.kind === k);
              return (
                <li key={k} className="rounded-2xl border border-line p-4">
                  <p className="flex items-center gap-2 text-sm font-medium text-ink-muted"><Building2 className="size-4" aria-hidden /> {KIND_LABEL[k]}</p>
                  <p className="mt-2 text-2xl font-semibold tabular-nums text-ink">{rows.length}</p>
                  <p className="mt-1 truncate text-xs text-ink-subtle">{rows.map((o) => o.name).join(", ") || "None yet"}</p>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
