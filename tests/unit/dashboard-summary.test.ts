import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dashboardVariant } from "@/components/admin-dashboard/variant";
import {
  formatDuration, healthChain, hoursUntil, insights, parseRange, type DashboardSummary, type IncidentRow, type LatestRow,
} from "@/lib/dashboard/summary";

const NOW = Date.parse("2026-12-17T09:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const reading = (metric: LatestRow["metric"], value: number, min = 2): LatestRow =>
  ({ site_id: "s1", metric, value, unit: "", measured_at: ago(min), source: "simulated" });
const incident = (over: Partial<IncidentRow>): IncidentRow => ({
  id: "i1", reference: "INC-1", title: "Pump running, no water flowing", status: "open", severity: "needs_attention",
  site_id: "s1", site_name: "Ngomano", detected_at: ago(10), assigned_at: null, assignee: null, condition: null, metric: null, ...over,
});

function summary(over: Partial<DashboardSummary> = {}): DashboardSummary {
  return {
    scope: { kind: "site", days: 7, from: ago(7 * 1440), personal: true, generated_at: ago(0) },
    systems: [{ site_id: "s1", name: "Ngomano", location: "Makueni", status: "normal", active_incidents: 0, last_reading_at: ago(2),
      is_simulated: true, latitude: null, longitude: null, location_source: null }],
    health: { total: 1, normal: 1, issues: 0, offline: 0 },
    incidents: { active: 0, needs_attention: 0, warning: 0, list: [] },
    maintenance: { in_progress: 0, awaiting: 0, verifying: 0, completed: 0 },
    supply: { bucket: "day", series: [], total_m3: 0 },
    latest: [],
    storage: [],
    communications: null,
    activity: [],
    repeated: [],
    platform: null,
    ...over,
  };
}

describe("parseRange", () => {
  it("accepts the three periods and falls back to 7 days", () => {
    expect(parseRange("24h")).toBe("24h");
    expect(parseRange("30d")).toBe("30d");
    expect(parseRange("1y")).toBe("7d");
    expect(parseRange(null)).toBe("7d");
  });
});

describe("healthChain", () => {
  it("never guesses: unmeasured stages say so", () => {
    const chain = healthChain([], [], NOW);
    expect(chain.map((c) => c.state)).toEqual(["Not monitored", "No recent data", "No recent data", "Not monitored", "Not set up"]);
  });
  it("reads fresh readings and flags a pump fault from an open incident", () => {
    const latest = [reading("flow_rate", 3.2), reading("pump_running", 1), reading("tank_level", 64)];
    expect(healthChain(latest, [], NOW).slice(0, 3).map((c) => c.state)).toEqual(["Available", "Running", "64% full"]);
    const fault = healthChain(latest, [incident({ condition: "pump_on_no_flow" })], NOW);
    expect(fault[1]).toMatchObject({ state: "Fault", tone: "crit", href: "/alerts" });
  });
  it("ignores stale readings (older than 15 minutes)", () => {
    expect(healthChain([reading("pump_running", 1, 30)], [], NOW)[1].state).toBe("No recent data");
  });
  it("shows a low river at the source from its incident", () => {
    const chain = healthChain([reading("flow_rate", 0)], [incident({ metric: "source_level", condition: "below" })], NOW);
    expect(chain[0]).toMatchObject({ state: "Too low", tone: "crit", href: "/alerts" });
  });
  it("marks low storage critical", () => {
    expect(healthChain([reading("tank_level", 12)], [], NOW)[2].tone).toBe("crit");
  });
});

describe("hoursUntil", () => {
  it("needs enough readings and a real fall", () => {
    expect(hoursUntil(60, -2, 11)).toBeNull();
    expect(hoursUntil(60, 0.5, 100)).toBeNull();
    expect(hoursUntil(60, -0.01, 100)).toBeNull();
    expect(hoursUntil(60, null, 100)).toBeNull();
  });
  it("divides the distance to the floor by the rate", () => {
    expect(hoursUntil(60, -2, 288, 30)).toBe(15);
    expect(formatDuration(15)).toBe("about 15 hours");
    expect(formatDuration(72)).toBe("about 3 days");
    expect(formatDuration(0.5)).toBe("under an hour");
  });
});

describe("insights", () => {
  it("is empty when nothing unusual was recorded", () => {
    expect(insights(summary(), NOW)).toEqual([]);
  });
  it("forecasts falling storage from the recorded trend, with its evidence", () => {
    const s = summary({ latest: [reading("tank_level", 60)], storage: [{ site_id: "s1", pct_per_hour: -2, readings: 288 }] });
    const [i] = insights(s, NOW);
    expect(i.title).toBe("Storage may drop below 30% in about 15 hours");
    expect(i.evidence).toContain("288 readings");
    expect(i.tone).toBe("crit");
  });
  it("reports repeated faults and systems that stopped reporting", () => {
    const s = summary({
      repeated: [{ site_id: "s1", rule_id: "r1", title: "Pump fault", times: 3, last_at: ago(5), reference: "INC-9" }],
      systems: [{ ...summary().systems[0], status: "offline" }],
    });
    expect(insights(s, NOW).map((i) => i.id)).toEqual(["repeat-s1-r1", "offline-s1"]);
  });
});

describe("dashboardVariant (one dashboard, perspectives)", () => {
  const base = { category: null, role: null, servicePreview: false } as const;
  it("gives each administrator category its own perspective", () => {
    for (const p of ["super", "county", "company", "committee"] as const) {
      expect(dashboardVariant({ ...base, perspective: p, category: p })).toBe(p);
    }
  });
  it("shows System overview for a focused system and the site Dashboard for site administrators", () => {
    expect(dashboardVariant({ ...base, perspective: "site", category: "county" })).toBe("system");
    expect(dashboardVariant({ ...base, perspective: "site", role: "admin" })).toBe("site");
    expect(dashboardVariant({ ...base, perspective: "site", role: "committee" })).toBe("site");
  });
  it("keeps Operator Home for operators, technicians and service previews", () => {
    expect(dashboardVariant({ ...base, perspective: "site", role: "operator" })).toBe("operator");
    expect(dashboardVariant({ ...base, perspective: "site", role: "technician" })).toBe("operator");
    expect(dashboardVariant({ ...base, perspective: "super", category: "super", servicePreview: true })).toBe("operator");
  });
});

describe("honesty", () => {
  it("copies no mockup figures and claims no AI", () => {
    const src = ["src/components/admin-dashboard/admin-dashboard.tsx", "src/components/admin-dashboard/sections.tsx"]
      .map((f) => readFileSync(f, "utf8")).join("\n");
    expect(src).not.toMatch(/KES|Ksh|\b12,?458\b|AI insights/);
    expect(src).toContain("rules, not AI");
  });
});
