import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { config } from "@/proxy";
import { ALL_MODULES, NAV_GROUPS, SOON_MODULES } from "@/lib/nav/modules";

describe("Administrator sidebar registry", () => {
  it("has the owner's groups in order, with Trust & legal under Settings", () => {
    expect(NAV_GROUPS.map((g) => g.label)).toEqual(["Overview", "Operations", "Services", "Administration"]);
    expect(ALL_MODULES.map((m) => m.label)).toEqual([
      "Dashboard", "Water systems", "Infrastructure", "Smart meters", "Alerts & incidents", "Maintenance",
      "Customers", "Billing & payments", "Communications", "Reports & analytics", "Users", "Security & audit", "Settings",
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
  it("gives every unfinished module an honest one-line description and keeps admin modules admin-only", () => {
    for (const m of SOON_MODULES) expect(m.description.length).toBeGreaterThan(20);
    expect(ALL_MODULES.filter((m) => m.adminOnly).map((m) => m.slug)).toEqual(["users", "security-audit"]);
  });
  it("requires a session for every module (the server proxy covers each route)", () => {
    const matcher = config.matcher.map((m) => m.replace("/:path*", ""));
    for (const m of ALL_MODULES) expect(matcher).toContain(m.href);
  });
});
