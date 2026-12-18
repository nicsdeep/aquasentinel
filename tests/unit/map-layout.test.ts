import { describe, expect, it } from "vitest";
import { affectedStretch, geofence, infrastructureLayers, metres, midpoint, type GeoAsset, type MapIncident } from "@/lib/map/layout";

const route: [number, number][] = [[-1.7712, 37.8105], [-1.7705, 37.817], [-1.7698, 37.8205], [-1.769, 37.824], [-1.7684, 37.8268], [-1.7678, 37.829], [-1.7669, 37.8318], [-1.7655, 37.8372]];
const assets: GeoAsset[] = [
  { id: "pump", site_id: "s", kind: "intake_pump", name: "Pump", latitude: -1.7705, longitude: 37.817, route: null, is_surveyed: false,
    details: { map_label: "Pump P-01", intake: { name: "Intake", lat: -1.7712, lng: 37.8105 } } },
  { id: "tank", site_id: "s", kind: "storage_tank", name: "Tank", latitude: -1.7655, longitude: 37.8372, route: null, is_surveyed: false, details: { map_label: "Tank T-01" } },
  { id: "pipe", site_id: "s", kind: "pipeline", name: "Main", latitude: null, longitude: null, route, is_surveyed: false,
    details: { leak_segment: [3, 6], sensors: [{ code: "S-02", name: "Pressure sensor", measures: "pressure", lat: -1.769, lng: 37.824 }] } },
  { id: "unit", site_id: "s", kind: "monitoring_unit", name: "MU-01", latitude: null, longitude: null, route: null, is_surveyed: false, details: null },
];
const leak = (status: string): MapIncident => ({ id: "i", reference: "AS-0019", site_id: "s", asset_id: "pipe", status, severity: "needs_attention", title: "Suspected pipeline leak", condition: "flow_imbalance" });

describe("infrastructure map layout", () => {
  it("draws intake, pump and tank with their map labels, and the pipeline green when all is well", () => {
    const l = infrastructureLayers(assets, []);
    expect(l.markers.map((m) => m.label)).toEqual(["Intake", "Pump P-01", "Tank T-01"]);
    expect(l.lines).toHaveLength(1);
    expect(l.lines[0].tone).toBe("ok");
    expect(l.areas).toHaveLength(0);
  });

  it("marks an active leak: red affected stretch, leak marker with the reference, dashed geofence", () => {
    const l = infrastructureLayers(assets, [leak("assigned")], { fence: "polygon" });
    const red = l.lines.find((x) => x.tone === "crit")!;
    expect(red.points).toEqual(route.slice(3, 7));
    const pin = l.markers.find((m) => m.icon === "leak")!;
    expect(pin.label).toBe("Leak (AS-0019)");
    expect(pin.href).toBe("/alerts/AS-0019");
    expect(l.areas[0].dashed).toBe(true);
    expect(infrastructureLayers(assets, [leak("open")]).areas[0].radiusM).toBeGreaterThan(0);
  });

  it("circles the pump of an active pump fault (recorded on the water system) and links it to the incident", () => {
    const fault: MapIncident = { id: "f", reference: "AS-0022", site_id: "s", asset_id: null, status: "open", severity: "needs_attention", title: "Pump running but no water flowing", condition: "pump_on_no_flow" };
    const l = infrastructureLayers(assets, [fault]);
    const pump = l.markers.find((m) => m.id === "pump")!;
    expect(pump.tone).toBe("crit");
    expect(pump.href).toBe("/alerts/AS-0022");
    expect(l.areas).toHaveLength(1);
    expect([l.areas[0].lat, l.areas[0].lng]).toEqual([-1.7705, 37.817]);
    expect(l.areas[0].label).toContain("Pump P-01");
    expect(l.lines.every((x) => x.tone === "ok")).toBe(true);
    for (const s of ["recovered", "closed"]) expect(infrastructureLayers(assets, [{ ...fault, status: s }]).areas).toHaveLength(0);
    // Another water system's pump fault never circles this pump.
    expect(infrastructureLayers(assets, [{ ...fault, site_id: "other" }]).areas).toHaveLength(0);
  });

  it("circles a low river at the intake, a solar failure at the solar array and low storage at the tank", () => {
    const solarAsset: GeoAsset = { id: "solar", site_id: "s", kind: "solar_power", name: "Solar array", latitude: -1.769, longitude: 37.821, route: null, is_surveyed: false, details: null };
    const base = { site_id: "s", status: "open", severity: "needs_attention" } as const;
    const river: MapIncident = { ...base, id: "r", reference: "AS-0030", asset_id: "pump", title: "River too low at the intake", condition: "below", metric: "source_level" };
    const solar: MapIncident = { ...base, id: "p", reference: "AS-0031", asset_id: "solar", title: "Solar power failure", condition: "below", metric: "battery_voltage" };
    const tank: MapIncident = { ...base, id: "t", reference: "AS-0032", asset_id: null, title: "Low storage level", condition: "below", metric: "tank_level", severity: "warning" };
    const l = infrastructureLayers([...assets, solarAsset], [river, solar, tank]);
    const at = (ref: string) => l.areas.filter((a) => a.label.startsWith(ref)).map((a) => [a.lat, a.lng]);
    expect(at("AS-0030")).toEqual([[-1.7712, 37.8105]]);
    expect(l.markers.find((m) => m.id === "pump-intake")).toMatchObject({ tone: "crit", href: "/alerts/AS-0030" });
    expect(at("AS-0031")).toEqual([[-1.769, 37.821]]);
    expect(l.markers.some((m) => m.id === "solar" && m.href === "/alerts/AS-0031")).toBe(true);
    expect(at("AS-0032")).toEqual([[-1.7655, 37.8372]]);
    // Without a placed solar array, a solar failure is circled at the pump it powers; the array is hidden when all is well.
    expect(infrastructureLayers(assets, [solar]).areas.map((a) => [a.lat, a.lng])).toEqual([[-1.7705, 37.817]]);
    expect(infrastructureLayers([...assets, solarAsset], []).markers.some((m) => m.id === "solar")).toBe(false);
    for (const s of ["recovered", "closed"]) expect(infrastructureLayers([...assets, solarAsset], [{ ...river, status: s }, { ...solar, status: s }]).areas).toHaveLength(0);
  });

  it("returns to normal once restoration is verified or the incident is closed", () => {
    for (const s of ["recovered", "closed"]) {
      const l = infrastructureLayers(assets, [leak(s)]);
      expect(l.lines.every((x) => x.tone === "ok")).toBe(true);
      expect(l.markers.some((m) => m.icon === "leak")).toBe(false);
    }
  });

  it("shows sensors and coordinates only when asked (incident page)", () => {
    expect(infrastructureLayers(assets, []).markers.some((m) => m.icon === "sensor")).toBe(false);
    const d = infrastructureLayers(assets, [], { sensors: true, coords: true });
    expect(d.markers.find((m) => m.icon === "sensor")?.label).toBe("S-02");
    expect(d.markers[0].detail.at(-1)).toBe("-1.7712, 37.8105");
  });

  it("puts the leak midway along the affected stretch and fences every point of it", () => {
    const stretch = affectedStretch(route, [3, 6]);
    const mid = midpoint(stretch);
    const total = stretch.slice(1).reduce((a, p, k) => a + metres(stretch[k], p), 0);
    expect(Math.abs(metres(stretch[0], mid) - total / 2)).toBeLessThan(total * 0.15);
    const fence = geofence(stretch, 220);
    const lats = fence.map((p) => p[0]);
    for (const p of stretch) expect(p[0]).toBeGreaterThan(Math.min(...lats));
    expect(affectedStretch(route, [6, 3])).toEqual(route);
  });
});
