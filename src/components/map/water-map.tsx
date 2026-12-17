"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  Droplet, Factory, Maximize, MapPin, Minimize, RadioTower, Sun, TriangleAlert, Warehouse, Waves, type LucideIcon,
} from "lucide-react";
import "leaflet/dist/leaflet.css";
import type * as L from "leaflet";
import { cn } from "@/lib/cn";
import type { LatLng, MapTone, MarkerIcon } from "@/lib/map/layout";

export type { MapTone } from "@/lib/map/layout";

/** SVG and canvas cannot read CSS variables, so the map mirrors the status tokens (pipelines use a brighter water green). */
const TONE_COLOUR = { ok: "#15803d", warn: "#b45309", crit: "#dc2626", off: "#64748b", info: "#00738c" } as const;
const PIPE_OK = "#3fd14f";
const MARKER_BG: Record<MarkerIcon, string> = {
  source: "#0a5fa8", pump: "#0a4f8f", tank: "#0a5fa8", solar: "#0a4f8f", sensor: "#0f9d58", leak: "#dc2626", system: "#00738c",
};
const ICONS: Record<MarkerIcon, LucideIcon> = {
  source: Droplet, pump: Factory, tank: Warehouse, solar: Sun, sensor: RadioTower, leak: TriangleAlert, system: Waves,
};

export interface MapMarker {
  id: string;
  lat: number;
  lng: number;
  label: string;
  /** One or two plain lines shown when the marker is selected (status, readings, incidents, coordinates). */
  detail: string[];
  tone: MapTone;
  href?: string;
  /** Round icon pin with a permanent label (infrastructure); without it, a small status dot. */
  icon?: MarkerIcon;
  /** Second line under a permanent label (e.g. coordinates). */
  sub?: string;
}
export interface MapLine {
  id: string;
  points: LatLng[];
  label: string;
  tone: MapTone;
  dashed?: boolean;
}
export interface MapArea {
  id: string;
  label: string;
  tone: MapTone;
  /** A circle … */
  lat?: number;
  lng?: number;
  radiusM?: number;
  /** … or a polygon (a geofence). */
  polygon?: LatLng[];
  dashed?: boolean;
}

const LAYERS = {
  map: {
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom: 19,
  },
  satellite: {
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics",
    maxZoom: 19,
  },
} as const;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function pinHtml(icon: MarkerIcon) {
  const Icon = ICONS[icon];
  const svg = renderToStaticMarkup(<Icon width={icon === "sensor" ? 14 : 18} height={icon === "sensor" ? 14 : 18} color="#ffffff" strokeWidth={2.25} aria-hidden />);
  const size = icon === "sensor" ? 26 : 36;
  return `<span class="as-pin${icon === "leak" ? " as-pin-leak" : ""}" style="width:${size}px;height:${size}px;background:${MARKER_BG[icon]}">${svg}</span>`;
}

/**
 * The one AquaSentinel map (owner's choice, 17 Dec 2026): OpenStreetMap or Esri satellite imagery, with markers, lines,
 * circles and geofences from the database only. Leaflet loads in the browser on first use; tiles come from the
 * providers named in the Privacy and Cookie notices (no cookies are set). Coordinates are never invented: callers pass
 * only recorded ones, and say in `note` or `place` where they come from.
 */
export function WaterMap({
  markers, lines = [], areas = [], onSelect, className, label, initialLayer = "satellite", note, place, toolbar, legend = false,
}: {
  markers: MapMarker[];
  lines?: MapLine[];
  areas?: MapArea[];
  onSelect?: (id: string) => void;
  className?: string;
  /** Accessible name for the map region. */
  label: string;
  initialLayer?: keyof typeof LAYERS;
  /** One honest line under the map (e.g. where the coordinates come from). */
  note?: string;
  /** Place name and coordinates shown in the bottom-left chip. */
  place?: { name: string; lat: number; lng: number };
  /** Extra controls next to the Map / Satellite switch (e.g. a layer filter). */
  toolbar?: ReactNode;
  /** Pipeline / Affected / Geofence key. */
  legend?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const tiles = useRef<L.TileLayer | null>(null);
  const overlay = useRef<L.LayerGroup | null>(null);
  const lib = useRef<typeof L | null>(null);
  const fitted = useRef<string>("");
  const [layer, setLayer] = useState<keyof typeof LAYERS>(initialLayer);
  const [ready, setReady] = useState(false);
  const [full, setFull] = useState(false);
  const [selected, setSelected] = useState<MapMarker | null>(null);

  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then((mod) => {
      const Lf = (mod.default ?? mod) as typeof L;
      if (cancelled || !host.current || map.current) return;
      lib.current = Lf;
      map.current = Lf.map(host.current, { zoomControl: false, attributionControl: false, scrollWheelZoom: false });
      Lf.control.attribution({ position: "bottomright", prefix: false }).addTo(map.current);
      Lf.control.scale({ position: "bottomright", imperial: false, maxWidth: 110 }).addTo(map.current);
      Lf.control.zoom({ position: "bottomright" }).addTo(map.current);
      overlay.current = Lf.layerGroup().addTo(map.current);
      map.current.setView([-1.3, 37.9], 6);
      setReady(true);
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const Lf = lib.current;
    if (!ready || !Lf || !map.current) return;
    tiles.current?.remove();
    const t = LAYERS[layer];
    tiles.current = Lf.tileLayer(t.url, { attribution: t.attribution, maxZoom: t.maxZoom }).addTo(map.current);
  }, [ready, layer]);

  useEffect(() => {
    const Lf = lib.current;
    const group = overlay.current;
    if (!ready || !Lf || !group || !map.current) return;
    group.clearLayers();
    for (const a of areas) {
      const style = { color: TONE_COLOUR[a.tone], weight: a.dashed ? 2 : 1, dashArray: a.dashed ? "8 6" : undefined, fillColor: TONE_COLOUR[a.tone], fillOpacity: 0.22 };
      const shape = a.polygon ? Lf.polygon(a.polygon, style) : a.lat != null && a.lng != null ? Lf.circle([a.lat, a.lng], { ...style, radius: a.radiusM ?? 200 }) : null;
      shape?.bindTooltip(esc(a.label)).addTo(group);
    }
    for (const l of lines) {
      const colour = l.tone === "ok" ? PIPE_OK : TONE_COLOUR[l.tone];
      Lf.polyline(l.points, { color: "#ffffff", weight: 8, opacity: 0.55 }).addTo(group);
      Lf.polyline(l.points, { color: colour, weight: 5, dashArray: l.dashed ? "10 8" : undefined }).bindTooltip(esc(l.label)).addTo(group);
    }
    for (const m of markers) {
      let marker: L.Marker | L.CircleMarker;
      if (m.icon) {
        const size = m.icon === "sensor" ? 26 : 36;
        marker = Lf.marker([m.lat, m.lng], {
          icon: Lf.divIcon({ html: pinHtml(m.icon), className: "as-pin-wrap", iconSize: [size, size], iconAnchor: [size / 2, size / 2] }),
          keyboard: true, title: m.label, alt: m.label, zIndexOffset: m.icon === "leak" ? 1000 : m.icon === "sensor" ? -100 : 0,
        });
        if (m.icon !== "sensor") {
          const text = `<strong>${esc(m.label)}</strong>${m.sub ? `<br><span>${esc(m.sub)}</span>` : ""}`;
          const leak = m.icon === "leak";
          marker.bindTooltip(text, { permanent: true, direction: leak ? "top" : "right", offset: leak ? [10, -size / 2 - 2] : [size / 2 - 2, 0], className: cn("as-map-label", m.icon === "leak" && "as-map-label-crit") });
        } else {
          marker.bindTooltip(esc(m.label), { direction: "top", offset: [0, -12] });
        }
      } else {
        marker = Lf.circleMarker([m.lat, m.lng], { radius: 9, color: "#ffffff", weight: 3, fillColor: TONE_COLOUR[m.tone], fillOpacity: 1 })
          .bindTooltip(esc(m.label), { direction: "top", offset: [0, -8] });
      }
      marker.addTo(group).on("click", () => {
        setSelected(m);
        onSelect?.(m.id);
      });
    }
    // Fit once per set of places (not on every live update), so a person's zoom and pan are kept.
    const key = [...markers.map((m) => m.id), ...lines.map((l) => l.id)].sort().join("|");
    if (key !== fitted.current) {
      fitted.current = key;
      const bounds = Lf.latLngBounds([...markers.map((m) => [m.lat, m.lng] as LatLng), ...lines.flatMap((l) => l.points)]);
      if (bounds.isValid()) map.current.fitBounds(bounds.pad(0.12), { maxZoom: 16 });
    }
  }, [ready, markers, lines, areas, onSelect]);

  useEffect(() => {
    const onChange = () => {
      setFull(document.fullscreenElement === box.current);
      setTimeout(() => map.current?.invalidateSize(), 50);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  function toggleFull() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void box.current?.requestFullscreen?.();
  }

  return (
    <div ref={box} className={cn("relative isolate flex flex-col overflow-hidden border border-line bg-surface-muted", full ? "rounded-none" : "rounded-2xl", className)}>
      <div ref={host} role="region" aria-label={label} className="min-h-0 flex-1" />
      <div className="absolute left-3 right-16 top-3 z-[500] flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-xl bg-surface p-1 shadow-card" role="group" aria-label="Map style">
          {(["map", "satellite"] as const).map((k) => (
            <button key={k} type="button" aria-pressed={layer === k} onClick={() => setLayer(k)}
              className={cn("min-h-9 rounded-lg px-3.5 text-sm font-semibold", layer === k ? "bg-accent text-white" : "text-ink hover:bg-surface-muted")}>
              {k === "map" ? "Map" : "Satellite"}
            </button>
          ))}
        </div>
        {toolbar}
        {legend && (
          <ul className="hidden items-center gap-3 rounded-xl bg-surface px-3 py-2 text-xs font-medium text-ink shadow-card md:flex" aria-label="Map key">
            <li className="flex items-center gap-1.5"><span aria-hidden className="h-1.5 w-5 rounded-full" style={{ background: PIPE_OK }} />Pipeline</li>
            <li className="flex items-center gap-1.5"><span aria-hidden className="h-1.5 w-5 rounded-full" style={{ background: TONE_COLOUR.crit }} />Affected</li>
            <li className="flex items-center gap-1.5"><span aria-hidden className="h-3 w-5 rounded-sm border-2 border-dashed" style={{ borderColor: TONE_COLOUR.crit }} />Geofence</li>
          </ul>
        )}
      </div>
      <button type="button" onClick={toggleFull} aria-label={full ? "Exit full screen" : "Full screen"} title={full ? "Exit full screen" : "Full screen"}
        className="absolute right-3 top-3 z-[500] grid size-10 place-items-center rounded-xl bg-surface text-ink shadow-card hover:bg-surface-muted">
        {full ? <Minimize className="size-5" aria-hidden /> : <Maximize className="size-5" aria-hidden />}
      </button>
      {place && !selected && (
        <p className="pointer-events-none absolute bottom-3 left-3 z-[500] flex max-w-[calc(100%-7rem)] items-start gap-2 rounded-xl bg-[#0b1f33]/85 px-3 py-2 text-xs text-white sm:text-sm">
          <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="min-w-0"><span className="block truncate">{place.name}</span><span className="block tabular-nums">{place.lat.toFixed(4)}°, {place.lng.toFixed(4)}°</span></span>
        </p>
      )}
      {selected && (
        <div className="absolute bottom-7 left-3 right-3 z-[500] rounded-2xl bg-surface p-3 shadow-card sm:right-auto sm:max-w-xs" role="status">
          <p className="font-semibold text-ink">{selected.label}</p>
          {selected.detail.map((d) => <p key={d} className="text-sm text-ink-muted">{d}</p>)}
          <div className="mt-1 flex gap-4">
            {selected.href && <Link href={selected.href} className="inline-flex min-h-9 items-center text-sm font-semibold text-accent hover:underline">Open</Link>}
            <button type="button" onClick={() => setSelected(null)} className="min-h-9 text-sm font-medium text-ink-muted hover:text-ink">Close</button>
          </div>
        </div>
      )}
      {note && <p className="border-t border-line bg-surface px-3 py-2 text-xs text-ink-muted">{note}</p>}
    </div>
  );
}
