import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SITE_SEARCH_INDEX, SITE_SEARCH_SUGGESTIONS, searchSite, sectionId } from "@/lib/site/search";

const root = join(__dirname, "..", "..");
const pageFile = (path: string) => {
  if (path === "/") return join(root, "src/app/(site)/page.tsx");
  if (path === "/sign-in") return join(root, "src/app/sign-in/page.tsx");
  if (["/legal", "/privacy", "/terms", "/cookies", "/security"].includes(path)) return join(root, `src/app/(app)${path}/page.tsx`);
  return join(root, `src/app/(site)${path}/page.tsx`);
};

describe("public site search", () => {
  it("links only to pages that exist", () => {
    for (const e of SITE_SEARCH_INDEX) expect(existsSync(pageFile(e.href.split("#")[0])), e.href).toBe(true);
  });

  it("links sections to a Block with that title", () => {
    for (const e of SITE_SEARCH_INDEX.filter((x) => x.href.includes("#") && !x.href.includes("unit-parts") && !x.href.startsWith("/#"))) {
      const [path, id] = e.href.split("#");
      expect(readFileSync(pageFile(path), "utf8"), e.href).toContain(`<Block title="${e.label}"`);
      expect(sectionId(e.label)).toBe(id);
    }
  });

  it("finds pages, sections and keywords", () => {
    expect(searchSite("approach")[0].href).toBe("/approach");
    expect(searchSite("budget")[0].href).toBe("/pilot#budget");
    expect(searchSite("sms").map((e) => e.href)).toContain("/approach#built-for-ordinary-phones");
    expect(searchSite("esp32")[0].label).toBe("The monitoring unit's parts");
    expect(searchSite("billing")[0].href).toBe("/#ecosystem");
    expect(searchSite("  ")).toEqual([]);
    expect(searchSite("zzzz")).toEqual([]);
  });

  it("has suggestions for an empty search", () => {
    expect(SITE_SEARCH_SUGGESTIONS.every(Boolean)).toBe(true);
  });
});
