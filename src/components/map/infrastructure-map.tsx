"use client";

import { useMemo, useState } from "react";
import { WaterMap, type MapMarker } from "@/components/map/water-map";
import { must, useLive } from "@/lib/comms/use-live";
import { infrastructureLayers, type GeoAsset, type MapIncident } from "@/lib/map/layout";
import { getSupabase } from "@/lib/supabase/client";

type Filter = "all" | "pipelines" | "sensors" | "affected";
const FILTERS: Record<Filter, string> = { all: "All infrastructure", pipelines: "Pipelines", sensors: "Sensors", affected: "Affected only" };

/**
 * Water systems' infrastructure on the one map: intake, pump, tank, sensors and pipelines from `assets`, an active
 * suspected leak in red with its geofence (from `incidents`), live through Realtime. Used by every dashboard
 * perspective and the incident page, so they always agree. Systems without recorded infrastructure keep their dot
 * (`fallback`, keyed by site id).
 */
/** "Ngomano, Kibwezi East, Makueni County" → "Ngomano, Makueni County, Kenya" (the map chip, as in the owner's mockup). */
export function placeName(location: string) {
  const parts = location.split(",").map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return "Kenya";
  return [...new Set([parts[0], parts[parts.length - 1], "Kenya"])].join(", ");
}

export function InfrastructureMap({
  siteIds, fallback = [], place, className, label, detailed = false, onSelect,
}: {
  siteIds: string[];
  fallback?: MapMarker[];
  place?: { name: string; lat: number; lng: number };
  className?: string;
  label: string;
  /** Incident page (owner's mockup 3): coordinates on labels, sensors, the layer filter and the map key. */
  detailed?: boolean;
  onSelect?: (id: string) => void;
}) {
  const key = [...siteIds].sort().join(",");
  const { data } = useLive(siteIds.length === 1 ? siteIds[0] : null, ["assets", "incidents"], async () => {
    if (!siteIds.length) return { assets: [] as GeoAsset[], incidents: [] as MapIncident[] };
    const db = getSupabase()!;
    const [assets, incidents] = await Promise.all([
      db.from("assets").select("id, site_id, kind, name, latitude, longitude, route, is_surveyed, details").in("site_id", siteIds),
      db.from("incidents").select("id, reference, site_id, asset_id, status, severity, title, alert_rules(condition)")
        .in("site_id", siteIds).in("status", ["open", "acknowledged", "assigned"]),
    ]);
    return {
      assets: must(assets) as GeoAsset[],
      incidents: (must(incidents) as unknown as Array<Omit<MapIncident, "condition"> & { alert_rules: { condition: string } | null }>)
        .map(({ alert_rules, ...i }) => ({ ...i, condition: alert_rules?.condition ?? null })),
    };
  }, key);
  const [filter, setFilter] = useState<Filter>("all");

  const view = useMemo(() => {
    const layers = infrastructureLayers(data?.assets ?? [], data?.incidents ?? [], { sensors: detailed, coords: detailed, fence: detailed ? "polygon" : "circle" });
    const withGeo = new Set((data?.assets ?? []).filter((a) => a.latitude != null || a.route).map((a) => a.site_id));
    const dots = fallback.filter((m) => !withGeo.has(m.id));
    const keep = (kind: string) => filter === "all" || (filter === "affected" && kind === "affected")
      || (filter === "sensors" && kind === "sensor") || (filter === "pipelines" && kind !== "sensor");
    return {
      illustrative: layers.illustrative,
      markers: [...dots, ...layers.markers.filter((m) => keep(m.kind)).map((m) => ({
        ...m, sub: detailed && m.icon !== "sensor" ? m.detail[m.detail.length - 1] : undefined,
      }))] as MapMarker[],
      lines: layers.lines.filter((l) => filter !== "sensors" && keep(l.kind)),
      areas: layers.areas,
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- rebuilt when the data, the filter or the systems change
  }, [data, filter, detailed, key, fallback]);

  const toolbar = detailed ? (
    <label className="inline-flex">
      <span className="sr-only">Show</span>
      <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)}
        className="min-h-11 rounded-xl border-0 bg-surface px-3 text-sm font-medium text-ink shadow-card">
        {(Object.keys(FILTERS) as Filter[]).map((f) => <option key={f} value={f}>{FILTERS[f]}</option>)}
      </select>
    </label>
  ) : undefined;

  return (
    <WaterMap label={label} className={className} markers={view.markers} lines={view.lines} areas={view.areas}
      place={place} toolbar={toolbar} legend={detailed} onSelect={onSelect}
      note={view.illustrative ? "Infrastructure layout is illustrative, not surveyed." : undefined} />
  );
}
