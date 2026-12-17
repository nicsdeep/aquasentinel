import { describe, expect, it } from "vitest";
import { METHOD, collectionRate, dailyUse, kes, lastMonth, m3, maskPhone } from "@/lib/billing/format";

describe("billing format", () => {
  it("formats shillings and cubic metres", () => {
    expect(kes(1250)).toBe("KSh 1,250");
    expect(kes(12.5)).toBe("KSh 12.50");
    expect(m3(12.44)).toBe("12.4 m³");
    expect(m3(0.38)).toBe("0.38 m³");
    expect(m3(null)).toBe("–");
  });

  it("never shows a full mobile number in lists", () => {
    expect(maskPhone("+254712345678")).toBe("+2547•• ••• 678");
    expect(maskPhone(null)).toBe("No number");
  });

  it("names the simulated provider as simulated", () => {
    expect(METHOD.mpesa_simulated).toContain("simulated");
  });

  it("computes the collection rate, or nothing when nothing was billed", () => {
    expect(collectionRate(1000, 700)).toBe(70);
    expect(collectionRate(0, 0)).toBeNull();
  });

  it("defaults billing to last month", () => {
    expect(lastMonth(new Date(2026, 11, 17))).toBe("2026-11-01");
    expect(lastMonth(new Date(2027, 0, 5))).toBe("2026-12-01");
  });

  it("derives daily use from cumulative readings", () => {
    const now = new Date(2026, 11, 17, 15, 0);
    const readings = [
      { reading_m3: 100, read_at: new Date(2026, 11, 15, 23, 0).toISOString() },
      { reading_m3: 100.5, read_at: new Date(2026, 11, 16, 23, 0).toISOString() },
      { reading_m3: 100.8, read_at: new Date(2026, 11, 17, 12, 0).toISOString() },
    ];
    const days = dailyUse(readings, 2, now);
    expect(days.map((d) => d.m3)).toEqual([0.5, 0.3]);
    expect(dailyUse([], 1, now)[0].m3).toBeNull();
  });
});
