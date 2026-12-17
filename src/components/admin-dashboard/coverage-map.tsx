"use client";

import { useCallback, useMemo, useState } from "react";
import { MapPin } from "lucide-react";
import { ConfirmIdentity } from "@/components/auth/confirm-identity";
import { InfrastructureMap, placeName } from "@/components/map/infrastructure-map";
import type { MapMarker } from "@/components/map/water-map";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import type { DashboardSummary } from "@/lib/dashboard/summary";
import { SITE_STATUS } from "@/lib/status";
import { getSupabase } from "@/lib/supabase/client";
import { Panel } from "./sections";

const field = "mt-1 block w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-base";
const ERRORS: Record<string, string> = {
  not_authorised: "Only the Super administrator can record locations.",
  invalid_location: "Enter a latitude between -90 and 90 and a longitude between -180 and 180.",
  source_required: "Say where the coordinates come from (for example, a GPS reading at the intake).",
  not_found: "That water system no longer exists.",
};

/**
 * Water systems on the map, from coordinates recorded in the database only. A system without recorded coordinates is
 * listed, never placed. The Super administrator records a location with its source (recent code, audited).
 */
export function CoverageMap({ systems, canEdit, onFocus, title = "Coverage", onSaved, mapClass = "h-72" }: {
  systems: DashboardSummary["systems"]; canEdit: boolean; onFocus: (id: string) => void; title?: string; onSaved: () => void; mapClass?: string;
}) {
  const placed = systems.filter((s) => s.latitude != null && s.longitude != null);
  const missing = systems.filter((s) => s.latitude == null);
  const markers = useMemo<MapMarker[]>(() => placed.map((s) => ({
    id: s.site_id,
    lat: s.latitude!,
    lng: s.longitude!,
    label: s.name,
    detail: [`${SITE_STATUS[s.status].label} · ${s.active_incidents} open ${s.active_incidents === 1 ? "alert" : "alerts"}`, s.location],
    tone: SITE_STATUS[s.status].tone === "info" ? "info" : SITE_STATUS[s.status].tone,
  // eslint-disable-next-line react-hooks/exhaustive-deps -- rebuilt when the systems change
  })), [systems]);
  // Infrastructure markers open their own detail card; only a water system's dot focuses the dashboard on it.
  const onSelect = useCallback((id: string) => { if (systems.some((s) => s.site_id === id)) onFocus(id); }, [systems, onFocus]);
  const [editing, setEditing] = useState(false);
  const sources = [...new Set(placed.map((s) => s.location_source).filter(Boolean))];

  return (
    <Panel title={title} icon={MapPin}>
      {placed.length > 0 ? (
        <>
        <InfrastructureMap siteIds={placed.map((s) => s.site_id)} fallback={markers} onSelect={onSelect} className={mapClass}
          label="Water systems map" place={placed.length === 1 ? { name: placeName(placed[0].location), lat: placed[0].latitude!, lng: placed[0].longitude! } : undefined} />
        {sources.length > 0 && <p className="mt-2 text-xs text-ink-subtle">Locations: {sources.join("; ")}.</p>}
        </>
      ) : (
        <div className="grid min-h-40 place-items-center rounded-2xl bg-surface-muted p-4 text-center">
          <p className="max-w-sm text-sm text-ink-muted">
            No water system has a recorded location yet, so nothing is placed on the map. Locations are added from real
            coordinates only{canEdit ? "." : ", by the Super administrator."}
          </p>
        </div>
      )}
      {missing.length > 0 && (
        <p className="mt-2 text-xs text-ink-subtle">Without a location: {missing.map((s) => s.name).join(", ")}.</p>
      )}
      {canEdit && (editing
        ? <LocationForm systems={systems} onDone={() => { setEditing(false); onSaved(); }} onCancel={() => setEditing(false)} />
        : <Button variant="secondary" className="mt-3 self-start" onClick={() => setEditing(true)}><MapPin className="size-4" aria-hidden /> Record a location</Button>)}
    </Panel>
  );
}

function LocationForm({ systems, onDone, onCancel }: { systems: DashboardSummary["systems"]; onDone: () => void; onCancel: () => void }) {
  const { notify } = useToast();
  const [site, setSite] = useState(systems[0]?.site_id ?? "");
  const current = systems.find((s) => s.site_id === site);
  const [lat, setLat] = useState(current?.latitude?.toString() ?? "");
  const [lng, setLng] = useState(current?.longitude?.toString() ?? "");
  const [source, setSource] = useState(current?.location_source ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reauth, setReauth] = useState(false);

  async function save() {
    setBusy(true);
    setError(null);
    const { data, error: e } = await getSupabase()!.rpc("admin_site_location_set", {
      p_site: site, p_latitude: lat === "" ? null : Number(lat), p_longitude: lng === "" ? null : Number(lng), p_source: source,
    });
    setBusy(false);
    if (e) return setError("Could not reach the server. Check your connection and try again.");
    if (data === "reauth_required") return setReauth(true);
    if (data !== "ok") return setError(ERRORS[String(data)] ?? "The location was not saved.");
    notify("success", "Location recorded.");
    onDone();
  }

  return (
    <form className="mt-3 grid gap-3 rounded-2xl border border-line p-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <ConfirmIdentity open={reauth} onClose={() => setReauth(false)} onConfirmed={() => { setReauth(false); void save(); }} />
      <label className="block text-sm font-medium sm:col-span-2">
        Water system
        <select className={field} value={site} onChange={(e) => {
          const s = systems.find((x) => x.site_id === e.target.value);
          setSite(e.target.value); setLat(s?.latitude?.toString() ?? ""); setLng(s?.longitude?.toString() ?? ""); setSource(s?.location_source ?? "");
        }}>
          {systems.map((s) => <option key={s.site_id} value={s.site_id}>{s.name}</option>)}
        </select>
      </label>
      <label className="block text-sm font-medium">Latitude<input className={field} inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} placeholder="e.g. -2.45" /></label>
      <label className="block text-sm font-medium">Longitude<input className={field} inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)} placeholder="e.g. 38.05" /></label>
      <label className="block text-sm font-medium sm:col-span-2">
        Where the coordinates come from
        <input className={field} value={source} onChange={(e) => setSource(e.target.value)} maxLength={200} placeholder="GPS reading at the intake, 10 Jan 2027" />
      </label>
      {error && <p className="text-sm font-medium text-crit sm:col-span-2" role="alert">{error}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" variant="secondary" loading={busy}>Save location</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

/** One water system's infrastructure map (owner's screenshot: intake, pump, tank, pipeline, a leak in red). */
export function SystemMap({ system, className }: { system: DashboardSummary["systems"][number] | undefined; className?: string }) {
  if (!system) return null;
  if (system.latitude == null || system.longitude == null) {
    return (
      <section className={`grid min-h-40 place-items-center rounded-2xl border border-line bg-surface-muted p-4 text-center ${className ?? ""}`} aria-label="Map">
        <p className="max-w-sm text-sm text-ink-muted">No location is recorded for {system.name} yet, so it is not placed on the map.</p>
      </section>
    );
  }
  return (
    <InfrastructureMap siteIds={[system.site_id]} className={className ?? "h-80 lg:h-96"} label={`${system.name} map`}
      place={{ name: placeName(system.location), lat: system.latitude, lng: system.longitude }} />
  );
}
