import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PLATFORM, PROBLEM_LINE, SOLUTION_LINE, STAGES } from "@/lib/site/ecosystem";

describe("homepage ecosystem content", () => {
  it("follows the water journey in order", () => {
    expect(STAGES.map((s) => s.title)).toEqual(["River Athi", "Solar pumping", "Water storage", "Distribution", "Smart metering", "Households and farms"]);
  });

  it("uses only photos that exist", () => {
    for (const s of STAGES) if (s.photo) expect(existsSync(join(__dirname, "..", "..", "public", s.photo.src)), s.photo.src).toBe(true);
  });

  it("never presents unbuilt capabilities as live", () => {
    const planned = ["Customer meter readings", "Usage and bills by SMS", "Mobile-money payments", "Water balance: pumped vs delivered"];
    const all = [...STAGES.flatMap((s) => s.capabilities), ...PLATFORM];
    for (const label of planned) expect(all.find((c) => c.label === label)?.status, label).toBe("planned");
    expect(PLATFORM.find((c) => c.label === "Automated billing")?.status).toBe("planned");
    expect(PLATFORM.find((c) => c.label === "Analytics and AI insights")?.status).toBe("planned");
    expect(PLATFORM.find((c) => c.label === "SMS notifications")?.status).not.toBe("live");
  });

  it("keeps the problem statement to two sentences", () => {
    expect(`${PROBLEM_LINE} ${SOLUTION_LINE}`.split(/\.\s/).length).toBeLessThanOrEqual(2);
  });
});
