"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Maximize2, Minimize2 } from "lucide-react";
import "leaflet/dist/leaflet.css";
import type * as L from "leaflet";
import { cn } from "@/lib/cn";

/** SVG and canvas cannot read CSS variables, so the map mirrors the status tokens. */
const TONE_COLOUR = { ok: "#15803d", warn: "#b45309", crit: "#c81e1e", off: "#64748b", info: "#00738c" } as const;
export type MapTone = keyof typeof TONE_COLOUR;

export interface MapMarker {
  id: string;
  lat: number;
  lng: number;
  label: string;
  /** One or two plain lines shown when the marker is selected (status, readings, incidents). */
  detail: string[];
  tone: MapTone;
  href?: string;
}
export interface MapLine {
  id: string;
  points: [number, number][];
  label: string;
  tone: MapTone;
  dashed?: boolean;
}
export interface MapArea {
  id: string;
  lat: number;
  lng: number;
  radiusM: number;
  label: string;
  tone: MapTone;
}

const LAYERS = {
  map: {
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
  },
  satellite: {
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics and the GIS User Community",
    maxZoom: 19,
  },
} as const;

/**
 * The one AquaSentinel map (owner's choice, 17 Dec 2026): OpenStreetMap or Esri satellite imagery, markers, lines and
 * areas from the database only. Leaflet loads in the browser on first use; tiles come from the providers named in the
 * Privacy and Cookie notices (no cookies are set). Coordinates are never invented: callers pass only recorded ones.
 */
export function WaterMap({
  markers, lines = [], areas = [], onSelect, className, label, initialLayer = "satellite", note,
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
}) {
  const box = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const tiles = useRef<L.TileLayer | null>(null);
  const overlay = useRef<L.LayerGroup | null>(null);
  const lib = useRef<typeof L | null>(null);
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
      map.current = Lf.map(host.current, { zoomControl: true, attributionControl: true, scrollWheelZoom: false });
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
      Lf.circle([a.lat, a.lng], { radius: a.radiusM, color: TONE_COLOUR[a.tone], weight: 1, fillOpacity: 0.25 })
        .bindTooltip(a.label).addTo(group);
    }
    for (const l of lines) {
      Lf.polyline(l.points, { color: TONE_COLOUR[l.tone], weight: 5, dashArray: l.dashed ? "10 8" : undefined })
        .bindTooltip(l.label).addTo(group);
    }
    for (const m of markers) {
      const marker = Lf.circleMarker([m.lat, m.lng], {
        radius: 9, color: "#ffffff", weight: 3, fillColor: TONE_COLOUR[m.tone], fillOpacity: 1,
      }).bindTooltip(m.label, { direction: "top", offset: [0, -8] }).addTo(group);
      marker.on("click", () => {
        setSelected(m);
        onSelect?.(m.id);
      });
    }
    const bounds = Lf.latLngBounds([
      ...markers.map((m) => [m.lat, m.lng] as [number, number]),
      ...lines.flatMap((l) => l.points),
    ]);
    if (bounds.isValid()) map.current.fitBounds(bounds.pad(0.3), { maxZoom: 16 });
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
      <div className="absolute left-3 top-3 z-[500] inline-flex rounded-full bg-surface p-1 shadow-card" role="group" aria-label="Map style">
        {(["map", "satellite"] as const).map((k) => (
          <button key={k} type="button" aria-pressed={layer === k} onClick={() => setLayer(k)}
            className={cn("min-h-9 rounded-full px-3 text-sm font-medium", layer === k ? "bg-info-soft text-ink" : "text-ink-muted hover:text-ink")}>
            {k === "map" ? "Map" : "Satellite"}
          </button>
        ))}
      </div>
      <button type="button" onClick={toggleFull} aria-label={full ? "Exit full screen" : "Full screen"} title={full ? "Exit full screen" : "Full screen"}
        className="absolute right-3 top-3 z-[500] grid size-10 place-items-center rounded-full bg-surface text-ink shadow-card hover:bg-surface-muted">
        {full ? <Minimize2 className="size-4" aria-hidden /> : <Maximize2 className="size-4" aria-hidden />}
      </button>
      {selected && (
        <div className="absolute bottom-8 left-3 right-3 z-[500] rounded-2xl bg-surface p-3 shadow-card sm:right-auto sm:max-w-xs" role="status">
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
