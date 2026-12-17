import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { resolvePerspective } from "@/lib/auth/admin-scope";

const county = { id: "c", kind: "county" as const, name: "Makueni County" };
const committee = { id: "w", kind: "committee" as const, name: "Ngomano Water Committee" };
const company = { id: "k", kind: "company" as const, name: "A company" };

/** Unified administration (17 Dec 2026): the category and perspective come from the account, never from the screen. */
describe("resolvePerspective", () => {
  it("gives the Super administrator the platform, read-write", () => {
    expect(resolvePerspective({ platformAdmin: true, organisations: [], viewAs: null, focusedSite: null }))
      .toEqual({ perspective: "super", category: "super", org: null, readOnly: false });
  });
  it("makes View as read-only and shows the viewed organisation", () => {
    expect(resolvePerspective({ platformAdmin: true, organisations: [], viewAs: county, focusedSite: null }))
      .toEqual({ perspective: "county", category: "county", org: county, readOnly: true });
  });
  it("ignores View as for anyone but the Super administrator", () => {
    expect(resolvePerspective({ platformAdmin: false, organisations: [committee], viewAs: county, focusedSite: null }))
      .toEqual({ perspective: "committee", category: "committee", org: committee, readOnly: false });
  });
  it("uses the widest own organisation first (county, then company, then committee)", () => {
    expect(resolvePerspective({ platformAdmin: false, organisations: [committee, company, county], viewAs: null, focusedSite: null }).org).toBe(county);
    expect(resolvePerspective({ platformAdmin: false, organisations: [committee, company], viewAs: null, focusedSite: null }).org).toBe(company);
  });
  it("shows a focused water system inside the same category", () => {
    expect(resolvePerspective({ platformAdmin: true, organisations: [], viewAs: county, focusedSite: "s" }))
      .toEqual({ perspective: "site", category: "county", org: county, readOnly: true });
  });
  it("gives people without an administrator category their water system", () => {
    expect(resolvePerspective({ platformAdmin: false, organisations: [], viewAs: null, focusedSite: null }))
      .toEqual({ perspective: "site", category: null, org: null, readOnly: false });
  });
});

describe("One dashboard architecture", () => {
  it("has one dashboard route and no per-role dashboard routes or components", () => {
    const routes = readdirSync("src/app/(app)");
    expect(routes.filter((r) => /dashboard/i.test(r))).toEqual(["dashboard"]);
    const components = readdirSync("src/components/admin-dashboard");
    expect(components.filter((f) => /(county|company|committee|super).*\.tsx$/i.test(f))).toEqual([]);
  });
});
