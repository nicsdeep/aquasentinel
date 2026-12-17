import { describe, expect, it } from "vitest";
import { farmerReportPdf, pumpEventTitle, reportFileName, usageTotal, type FarmerHomeData } from "@/lib/farmer/report";
import { fit, SimplePdf, textWidth, wrap } from "@/lib/pdf/simple-pdf";
import { FARMER_NAV, NAV_GROUPS, visibleModule } from "@/lib/nav/modules";

const text = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join("");

const home: FarmerHomeData = {
  customer: { id: "c", name: "Stella Example", account_no: "NGM-0009", kind: "farm", zone: "Upper Ngomano", has_account: true, is_simulated: true },
  site: { id: "s", name: "Ngomano Community Water System", location: "Ngomano", timezone: "Africa/Nairobi", status: "normal", last_reading_at: null, is_simulated: true, auto_pump_control: true },
  latest: { tank_level: { value: 96, at: "2026-12-17T10:00:00Z" }, pump_running: { value: 0, at: "2026-12-17T10:00:00Z" } },
  meter: { serial: "NM-1", latest_m3: 800, latest_at: null, today_m3: 0.2, avg_daily_m3: 2.1, usage_status: "normal" },
  usage: [{ day: "2026-12-16", m3: 2 }, { day: "2026-12-17", m3: 1.5 }],
  bill: { number: "INV-1", period_start: "2026-11-01", usage_m3: 38, amount_kes: 3800, paid_kes: 0, status: "issued", due_on: "2026-12-15" },
  payments: [],
  pump_events: [{ action: "stop_pump", origin: "automatic", reason: "Tank full (96%): automatic stop so no water is wasted.", requested_at: "2026-12-17T09:59:30Z", confirmed_at: "2026-12-17T10:00:00Z", simulated: true }],
  service_events: [],
  messages: [],
  period: { days: 30, from: "2026-11-18T21:00:00Z", to: "2026-12-17T10:00:00Z" },
};

describe("farmer report (PDF)", () => {
  it("is a valid PDF whose cross-reference offsets point at its objects", () => {
    const bytes = farmerReportPdf(home, new Date("2026-12-17T10:05:00Z"));
    const s = text(bytes);
    expect(s.startsWith("%PDF-1.4")).toBe(true);
    expect(s.trimEnd().endsWith("%%EOF")).toBe(true);
    const xref = Number(s.match(/startxref\n(\d+)/)![1]);
    expect(s.slice(xref, xref + 4)).toBe("xref");
    const offsets = [...s.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    offsets.forEach((o, i) => expect(s.slice(o, o + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
  });

  it("states the automatic stop, its confirmation and the demonstration note; nothing invented", () => {
    const s = text(farmerReportPdf(home));
    expect(s).toContain("Tank full: pump stopped automatically");
    expect(s).toContain("Simulated local controller");
    expect(s).toContain("This water system is a demonstration");
    expect(s).toContain("Stella Example");
    expect(s).toContain("m\\263"); // "m³" in WinAnsi
    expect(s).not.toContain("Delivered");
  });

  it("names the file after the account and the day", () => {
    expect(reportFileName(home, new Date("2026-12-17T10:00:00Z"))).toBe("aquasentinel-report-NGM-0009-2026-12-17.pdf");
  });

  it("works for a farmer member with no customer record (no meter or bill invented)", () => {
    const farmer: FarmerHomeData = { ...home, customer: null, meter: null, bill: null, payments: [], usage: [], farmer: { name: "Stella Example", is_farmer_member: true } };
    const s = text(farmerReportPdf(farmer));
    expect(s).toContain("Stella Example");
    expect(s).toContain("Farmer");
    expect(reportFileName(farmer, new Date("2026-12-17T10:00:00Z"))).toBe("aquasentinel-report-Stella-Example-2026-12-17.pdf");
  });

  it("words pump events by who asked", () => {
    expect(pumpEventTitle({ ...home.pump_events![0], action: "start_pump" })).toBe("Tank refilling: pump restarted automatically");
    expect(pumpEventTitle({ ...home.pump_events![0], origin: "protective" })).toContain("suspected leak");
    expect(usageTotal(home.usage)).toBe(3.5);
  });

  it("breaks long pages and long text safely", () => {
    const pdf = new SimplePdf();
    pdf.addPage();
    expect(pdf.pageCount).toBe(2);
    expect(textWidth("Water", 10)).toBeGreaterThan(20);
    expect(fit("A very long name that does not fit", 10, 60).endsWith("...")).toBe(true);
    expect(wrap("one two three four five six", 10, 40).length).toBeGreaterThan(1);
  });
});

describe("farmer sidebar", () => {
  it("shows a farmer's own account only the Dashboard", () => {
    const all = NAV_GROUPS.flatMap((g) => g.modules);
    expect(all.filter((m) => visibleModule(m, { category: null, role: null, customer: true })).map((m) => m.slug)).toEqual(["dashboard"]);
    // Staff who are also customers keep their role's modules.
    expect(all.filter((m) => visibleModule(m, { category: null, role: "operator", customer: true })).length).toBeGreaterThan(1);
  });

  it("shows the Farmer role only the Dashboard, and the farmer menu links to sections of it", () => {
    const all = NAV_GROUPS.flatMap((g) => g.modules);
    expect(all.filter((m) => visibleModule(m, { category: null, role: "farmer", customer: false })).map((m) => m.slug)).toEqual(["dashboard"]);
    expect(FARMER_NAV.map((n) => n.href)).toEqual([
      "/dashboard", "/dashboard#my-water-system", "/dashboard#alerts", "/dashboard#water-usage", "/dashboard#reports", "/dashboard#messages",
    ]);
  });
});
