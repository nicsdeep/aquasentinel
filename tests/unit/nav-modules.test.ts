import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { config } from "@/proxy";
import { ALL_MODULES, NAV_GROUPS, visibleModule } from "@/lib/nav/modules";

describe("Administrator sidebar registry", () => {
  it("has the owner's groups in order, with Trust & legal under Settings", () => {
    expect(NAV_GROUPS.map((g) => g.label)).toEqual(["Overview", "Operations", "Services", "Administration"]);
    expect(ALL_MODULES.map((m) => m.label)).toEqual([
      "Dashboard", "Water systems", "Infrastructure", "Smart meters", "Alerts & incidents", "Maintenance",
      "Customers", "Billing & payments", "Communications", "Reports & analytics", "Users", "Organisations", "Security & audit",
      "Settings",
    ]);
    expect(ALL_MODULES.find((m) => m.slug === "settings")?.children?.[0]).toMatchObject({ href: "/legal", label: "Trust & legal" });
  });
  it("uses unique slugs, each with its own route (and no route without a module)", () => {
    const slugs = ALL_MODULES.map((m) => m.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    const routes = readdirSync("src/app/(app)");
    for (const m of ALL_MODULES) expect(routes).toContain(m.slug);
    expect(readdirSync("src/app/(site)")).not.toEqual(expect.arrayContaining(slugs));
  });
  it("has every module built (no Coming soon pages) and keeps admin modules admin-only", () => {
    for (const m of ALL_MODULES) expect(readFileSync(`src/app/(app)/${m.slug}/page.tsx`, "utf8")).not.toMatch(/coming.?soon/i);
    expect(ALL_MODULES.filter((m) => m.adminOnly).map((m) => m.slug)).toEqual(["users", "organisations", "security-audit"]);
  });
  it("requires a session for every module (the server proxy covers each route)", () => {
    const matcher = config.matcher.map((m) => m.replace("/:path*", ""));
    for (const m of ALL_MODULES) expect(matcher).toContain(m.href);
  });
});

/** Unified administration (17 Dec 2026): one sidebar registry, filtered by administrator category. */
describe("Sidebar by administrator category", () => {
  const visible = (category: Parameters<typeof visibleModule>[1]["category"], role?: Parameters<typeof visibleModule>[1]["role"]) =>
    ALL_MODULES.filter((m) => visibleModule(m, { category, role })).map((m) => m.slug);
  it("shows the Super administrator every module", () => {
    expect(visible("super")).toEqual(ALL_MODULES.map((m) => m.slug));
  });
  it("never shows county administrators customer, billing, meter, message or admin modules", () => {
    const county = visible("county");
    for (const s of ["customers", "billing", "smart-meters", "communications", "users", "organisations", "security-audit"]) expect(county).not.toContain(s);
    expect(county).toEqual(expect.arrayContaining(["dashboard", "water-systems", "alerts", "maintenance", "reports"]));
  });
  it("shows water companies and committees their service modules, never Super administrator modules", () => {
    for (const c of ["company", "committee"] as const) {
      const v = visible(c);
      expect(v).toEqual(expect.arrayContaining(["customers", "billing", "smart-meters"]));
      for (const s of ["users", "organisations", "security-audit"]) expect(v).not.toContain(s);
    }
  });
  it("keeps site roles' modules for an organisation administrator who also works on a water system", () => {
    expect(visible("committee", "operator")).toContain("communications");
    expect(visible("committee")).not.toContain("communications");
  });
  it("follows the site role for people without an administrator category", () => {
    expect(visible(null, "operator")).toContain("communications");
    expect(visible(null, "technician")).not.toContain("communications");
    expect(visible(null, "admin")).not.toContain("users");
  });
});
