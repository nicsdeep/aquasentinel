"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { ChevronRight, Network, Wrench } from "lucide-react";
import { InfrastructureMap, placeName } from "@/components/map/infrastructure-map";
import type { MapMarker } from "@/components/map/water-map";
import { Badge } from "@/components/ui/badge";
import { Eyebrow } from "@/components/ui/eyebrow";
import { useAdminScope } from "@/lib/auth/admin-scope";
import { formatAge, secondsSince } from "@/lib/format";
import { SITE_STATUS } from "@/lib/status";
import { useNow } from "@/lib/use-now";
import { useScopeSites } from "./use-scope-sites";

/**
 * Every water system in the person's scope, on the map and in a list: status (icon + word), open alerts and the last
 * reading, with links to the system's dashboard, infrastructure and maintenance. Live; nothing is stored twice.
 */
export function WaterSystems() {
  const { data: sites, failed, reload } = useScopeSites();
  const scope = useAdminScope();
  const router = useRouter();
  const now = useNow();
  const placed = (sites ?? []).filter((s) => s.latitude != null && s.longitude != null);
  const dots = useMemo<MapMarker[]>(() => placed.map((s) => ({
    id: s.id, lat: s.latitude!, lng: s.longitude!, label: s.name, tone: SITE_STATUS[s.status].tone === "info" ? "info" : SITE_STATUS[s.status].tone,
    detail: [`${SITE_STATUS[s.status].label} · ${s.active_incidents} open ${s.active_incidents === 1 ? "alert" : "alerts"}`, s.location],
  // eslint-disable-next-line react-hooks/exhaustive-deps -- rebuilt when the systems change
  })), [sites]);

  function open(id: string) {
    scope.focusSite(id);
    router.push("/dashboard");
  }

  return (
    <div className="space-y-6">
      <header>
        <Eyebrow>Overview</Eyebrow>
        <h1 className="type-h1 mt-2">Water systems</h1>
        {sites && <p className="mt-2 text-sm text-ink-muted">{sites.length} {sites.length === 1 ? "water system" : "water systems"} in your view.</p>}
      </header>

      {placed.length > 0 && (
        <InfrastructureMap siteIds={placed.map((s) => s.id)} fallback={dots} className="h-72 sm:h-96" label="Water systems map"
          place={placed.length === 1 ? { name: placeName(placed[0].location), lat: placed[0].latitude!, lng: placed[0].longitude! } : undefined} />
      )}

      {failed && !sites ? (
        <p role="alert" className="rounded-2xl border border-line bg-surface p-5 text-sm text-ink-muted">
          Water systems could not be loaded. <button onClick={() => void reload()} className="font-semibold text-accent hover:underline">Try again</button>
        </p>
      ) : !sites ? (
        <div className="h-48 animate-pulse rounded-2xl bg-surface-muted" aria-label="Loading" />
      ) : sites.length === 0 ? (
        <p className="rounded-2xl border border-line bg-surface p-5 text-sm text-ink-muted">No water system is linked to your account yet.</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          {sites.map((s) => {
            const st = SITE_STATUS[s.status];
            const Icon = st.icon;
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
                <button type="button" onClick={() => open(s.id)} className="min-w-0 flex-1 basis-60 text-left">
                  <span className="block font-semibold text-ink hover:underline">{s.name}</span>
                  <span className="block text-sm text-ink-muted">{s.location}</span>
                </button>
                <Badge tone={st.tone}><Icon className="size-3.5" aria-hidden />{st.label}</Badge>
                <Link href="/alerts" className="text-sm text-ink-muted hover:text-ink">
                  <span className="font-semibold text-ink">{s.active_incidents}</span> open {s.active_incidents === 1 ? "alert" : "alerts"}
                </Link>
                <span className="text-sm text-ink-muted">
                  {s.last_reading_at ? `Last reading ${formatAge(secondsSince(s.last_reading_at, now))}` : "No readings yet"}
                </span>
                <span className="flex items-center gap-1">
                  <Link href={`/infrastructure?site=${s.id}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-accent hover:bg-surface-muted">
                    <Network className="size-4" aria-hidden />Infrastructure
                  </Link>
                  <Link href={`/maintenance?site=${s.id}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-accent hover:bg-surface-muted">
                    <Wrench className="size-4" aria-hidden />Maintenance
                  </Link>
                  <button type="button" onClick={() => open(s.id)} aria-label={`Open ${s.name} dashboard`}
                    className="grid size-11 place-items-center rounded-full text-ink-muted hover:bg-surface-muted hover:text-ink">
                    <ChevronRight className="size-5" aria-hidden />
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
