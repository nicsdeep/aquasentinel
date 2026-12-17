import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** A component that renders itself loops forever and crashes the browser tab (found 18 Dec 2026 on a dashboard tile). */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".tsx") ? [p] : [];
  });
}

describe("components", () => {
  it("never render themselves", () => {
    const found: string[] = [];
    for (const f of files("src")) {
      const s = readFileSync(f, "utf8");
      const starts = [...s.matchAll(/\n(?:export )?function (\w+)\(/g)];
      starts.forEach((m, i) => {
        const body = s.slice(m.index! + m[0].length, starts[i + 1]?.index ?? s.length);
        if (new RegExp(`<${m[1]}[\\s/>]`).test(body)) found.push(`${f}: ${m[1]}`);
      });
    }
    expect(found).toEqual([]);
  });
});
