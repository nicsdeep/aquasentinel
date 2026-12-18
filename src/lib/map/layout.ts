/**
 * Infrastructure on the map (owner's request 17 Dec 2026): intake, pump, tank, solar, sensors and pipeline routes from
 * `assets`, with an active suspected leak drawn in red and a geofence around the affected stretch. Pure and
 * deterministic so the dashboard and the incident page draw exactly the same picture (unit-tested). Every other active
 * fault is circled where it is (owner's request, 18 Dec 2026): pump, intake (low river), solar array, tank.
 */
export type LatLng = [number, number];
export type MarkerIcon = "source" | "pump" | "tank" | "solar" | "sensor" | "leak" | "system";
export type MapTone = "ok" | "warn" | "crit" | "off" | "info";

export interface GeoAsset {
  id: string;
  site_id: string;
  kind: string;
  name: string;
  latitude: number | null;
  longitude: number | null;
  route: LatLng[] | null;
  is_surveyed: boolean;
  details: {
    map_label?: string;
    intake?: { name: string; lat: number; lng: number };
    sensors?: { code: string; name: string; measures: string; lat: number; lng: number }[];
    leak_segment?: [number, number];
  } | null;
}

export interface MapIncident {
  id: string;
  reference: string;
  site_id: string;
  asset_id: string | null;
  status: string;
  severity: string;
  title: string;
  condition: string | null;
  /** The rule's metric (e.g. source_level for a low river, battery_voltage for a solar failure). */
  metric?: string | null;
}

export interface LayoutMarker {
  id: string;
  lat: number;
  lng: number;
  label: string;
  detail: string[];
  tone: MapTone;
  icon: MarkerIcon;
  kind: "infrastructure" | "sensor" | "affected";
  href?: string;
}
export interface LayoutLine { id: string; points: LatLng[]; label: string; tone: MapTone; kind: "infrastructure" | "affected" }
export interface LayoutArea { id: string; polygon?: LatLng[]; lat?: number; lng?: number; radiusM?: number; label: string; tone: MapTone; dashed: boolean; kind: "affected" }

const ACTIVE = new Set(["open", "acknowledged", "assigned"]);
const KIND_ICON: Record<string, MarkerIcon> = { intake_pump: "pump", storage_tank: "tank", solar_power: "solar" };
const KIND_WORD: Record<string, string> = { intake_pump: "Pump", storage_tank: "Storage tank", solar_power: "Solar power" };

export const fmtCoord = (lat: number, lng: number) => `${lat.toFixed(4)}, ${lng.toFixed(4)}`;

/** Rules about the pump itself: an active one circles the pump. */
const PUMP_CONDITIONS = new Set(["pump_on_no_flow", "pump_on_low_flow"]);

export type FaultPlace = "pump" | "intake" | "solar" | "tank" | "asset";

/**
 * Where an active fault (other than a pipeline leak) is circled on the map: a low river at the intake, a solar failure
 * at the solar array, low storage at the tank, a pump fault at the pump, otherwise the asset the rule names. Null
 * when the fault has no place on the map (for example a monitoring unit that stopped reporting).
 */
export function faultPlace(i: MapIncident): FaultPlace | null {
  if (!ACTIVE.has(i.status) || i.condition === "flow_imbalance") return null;
  if (i.metric === "source_level") return "intake";
  if (i.metric === "battery_voltage" || i.metric === "solar_power") return "solar";
  if (i.metric === "tank_level") return "tank";
  if (i.condition && PUMP_CONDITIONS.has(i.condition)) return "pump";
  if (i.asset_id) return "asset";
  return null;
}

/** Is this incident a live suspected leak on a pipeline (drawn red until restoration is verified)? */
export function isActiveLeak(i: MapIncident) {
  return ACTIVE.has(i.status) && i.condition === "flow_imbalance";
}

/** The stretch of a route a leak affects: the recorded segment when known, otherwise the whole route. */
export function affectedStretch(route: LatLng[], segment?: [number, number]): LatLng[] {
  if (segment && segment[0] >= 0 && segment[1] < route.length && segment[0] < segment[1]) return route.slice(segment[0], segment[1] + 1);
  return route;
}

/** Point halfway along a polyline (by distance), where the suspected leak marker sits. */
export function midpoint(points: LatLng[]): LatLng {
  if (points.length === 1) return points[0];
  const seg = points.slice(1).map((p, k) => metres(points[k], p));
  let half = seg.reduce((a, b) => a + b, 0) / 2;
  for (let k = 0; k < seg.length; k++) {
    if (half <= seg[k] || k === seg.length - 1) {
      const t = seg[k] === 0 ? 0 : Math.min(1, half / seg[k]);
      const [a, b] = [points[k], points[k + 1]];
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    half -= seg[k];
  }
  return points[points.length - 1];
}

/** Equirectangular distance in metres (accurate enough for a few kilometres). */
export function metres(a: LatLng, b: LatLng) {
  const lat = ((a[0] + b[0]) / 2) * (Math.PI / 180);
  const dy = (b[0] - a[0]) * 111_320;
  const dx = (b[1] - a[1]) * 111_320 * Math.cos(lat);
  return Math.hypot(dx, dy);
}

/** A rounded geofence `bufferM` metres around a stretch of pipe: the convex hull of small octagons on each vertex. */
export function geofence(points: LatLng[], bufferM: number): LatLng[] {
  const pts: LatLng[] = [];
  for (const [lat, lng] of points) {
    const dLat = bufferM / 111_320;
    const dLng = bufferM / (111_320 * Math.cos((lat * Math.PI) / 180));
    for (let k = 0; k < 12; k++) {
      const t = (k / 12) * 2 * Math.PI;
      pts.push([lat + dLat * Math.sin(t), lng + dLng * Math.cos(t)]);
    }
  }
  return hull(pts);
}

function hull(points: LatLng[]): LatLng[] {
  const p = [...points].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  if (p.length < 3) return p;
  const cross = (o: LatLng, a: LatLng, b: LatLng) => (a[1] - o[1]) * (b[0] - o[0]) - (a[0] - o[0]) * (b[1] - o[1]);
  const lower: LatLng[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: LatLng[] = [];
  for (const q of [...p].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/**
 * Markers, lines and geofences for the water systems' infrastructure. Only assets with recorded coordinates are drawn;
 * an active suspected leak on a pipeline turns its affected stretch red, adds the leak marker and the geofence. When
 * restoration is verified (status recovered or closed) the same records draw the pipeline green again.
 */
export function infrastructureLayers(assets: GeoAsset[], incidents: MapIncident[], opts: { sensors?: boolean; coords?: boolean; solar?: boolean; fence?: "circle" | "polygon" } = {}) {
  const markers: LayoutMarker[] = [];
  const lines: LayoutLine[] = [];
  const areas: LayoutArea[] = [];
  const leaks = incidents.filter(isActiveLeak);
  const openByAsset = new Map<string, MapIncident>();
  for (const i of incidents) if (ACTIVE.has(i.status) && i.asset_id) openByAsset.set(i.asset_id, i);
  const sub = (lat: number, lng: number) => (opts.coords ? [fmtCoord(lat, lng)] : []);
  const faults = incidents.map((i) => ({ i, place: faultPlace(i) })).filter((f) => f.place);
  const circle = (i: MapIncident, lat: number, lng: number, label: string) =>
    areas.push({ id: `${i.id}-${label}`, lat, lng, radiusM: opts.fence === "polygon" ? 120 : 160,
      label: `${i.reference}: ${label} fault area`, tone: "crit", dashed: opts.fence === "polygon", kind: "affected" });

  for (const a of assets) {
    const label = a.details?.map_label ?? a.name;
    const site = (f: { i: MapIncident }) => f.i.site_id === a.site_id;
    // The faults drawn at this asset; one recorded on the water system (not on an asset) goes to its place.
    const here = faults.filter((f) => site(f) && (
      (f.place === "asset" && f.i.asset_id === a.id)
      || (f.place === "pump" && a.kind === "intake_pump" && (!f.i.asset_id || f.i.asset_id === a.id))
      || (f.place === "tank" && a.kind === "storage_tank")
      || (f.place === "solar" && a.kind === "solar_power" && a.latitude != null)
      || (f.place === "solar" && a.kind === "intake_pump" && !assets.some((x) => x.site_id === a.site_id && x.kind === "solar_power" && x.latitude != null))));
    const atIntake = a.details?.intake ? faults.find((f) => site(f) && f.place === "intake") : undefined;
    const hit = here[0]?.i ?? openByAsset.get(a.id);
    if (a.details?.intake) {
      const it = a.details.intake;
      markers.push({ id: `${a.id}-intake`, lat: it.lat, lng: it.lng, label: it.name, icon: "source", kind: "infrastructure",
        tone: atIntake ? "crit" : "info",
        detail: [atIntake ? `${atIntake.i.reference}: ${atIntake.i.title}` : `Water intake for ${label}`, ...sub(it.lat, it.lng)],
        href: atIntake ? `/alerts/${atIntake.i.reference}` : undefined });
      if (atIntake) circle(atIntake.i, it.lat, it.lng, it.name);
    }
    if (a.latitude != null && a.longitude != null && KIND_ICON[a.kind] && (a.kind !== "solar_power" || opts.solar || here.length > 0)) {
      markers.push({ id: a.id, lat: a.latitude, lng: a.longitude, label, icon: KIND_ICON[a.kind], kind: "infrastructure",
        tone: hit ? (hit.severity === "needs_attention" ? "crit" : "warn") : "info",
        detail: [hit ? `${hit.reference}: ${hit.title}` : `${KIND_WORD[a.kind]} · no open alert`, ...sub(a.latitude, a.longitude)],
        href: hit ? `/alerts/${hit.reference}` : undefined });
      for (const f of here) circle(f.i, a.latitude, a.longitude, label);
    }
    if (a.kind === "pipeline" && a.route && a.route.length > 1) {
      const leak = leaks.find((l) => l.asset_id === a.id);
      lines.push({ id: a.id, points: a.route, label, tone: "ok", kind: "infrastructure" });
      if (leak) {
        const stretch = affectedStretch(a.route, a.details?.leak_segment);
        const [lat, lng] = midpoint(stretch);
        lines.push({ id: `${a.id}-affected`, points: stretch, label: `${label}: affected section`, tone: "crit", kind: "affected" });
        markers.push({ id: `${leak.id}-leak`, lat, lng, label: `Leak (${leak.reference})`, icon: "leak", tone: "crit", kind: "affected",
          detail: ["Suspected leak (between the sensors either side)", ...sub(lat, lng)], href: `/alerts/${leak.reference}` });
        areas.push(opts.fence === "polygon"
          ? { id: `${leak.id}-geofence`, polygon: geofence(stretch, 220), label: `${leak.reference} incident area`, tone: "crit", dashed: true, kind: "affected" }
          : { id: `${leak.id}-geofence`, lat, lng, radiusM: 380, label: `${leak.reference} incident area`, tone: "crit", dashed: false, kind: "affected" });
      }
      for (const s of a.details?.sensors ?? []) {
        if (!opts.sensors) continue;
        markers.push({ id: `${a.id}-${s.code}`, lat: s.lat, lng: s.lng, label: s.code, icon: "sensor", tone: "info", kind: "sensor",
          detail: [`${s.name} (${s.code})`, ...sub(s.lat, s.lng)] });
      }
    }
  }
  return { markers, lines, areas, hasGeography: markers.length + lines.length > 0 };
}
