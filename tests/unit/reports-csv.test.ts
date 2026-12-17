import { describe, expect, it } from "vitest";
import { nonRevenueWater, toCsv, weeklyTrend } from "@/lib/reports/csv";

describe("report CSV", () => {
  it("quotes commas, quotes and new lines", () => {
    expect(toCsv(["a", "b"], [["x,y", 'say "hi"'], [1, null]])).toBe('a,b\r\n"x,y","say ""hi"""\r\n1,\r\n');
  });
  it("neutralises spreadsheet formulas but keeps negative numbers", () => {
    expect(toCsv(["v"], [["=HYPERLINK(1)"], ["-3.5"], ["+254700"]])).toBe("v\r\n'=HYPERLINK(1)\r\n-3.5\r\n'+254700\r\n");
  });
  it("computes non-revenue water only when it makes sense", () => {
    expect(nonRevenueWater(1000, 700)).toBe(30);
    expect(nonRevenueWater(0, 0)).toBeNull();
    expect(nonRevenueWater(100, 150)).toBeNull();
  });
});

describe("weeklyTrend", () => {
  const days = (a: number, b: number) => [...Array(7).fill({ m3: a }), ...Array(7).fill({ m3: b })];
  it("compares the last 7 days with the 7 before", () => {
    expect(weeklyTrend({ series: days(10, 12) })).toBe(20);
    expect(weeklyTrend({ series: days(10, 9) })).toBe(-10);
  });
  it("gives nothing without a full fortnight or earlier use", () => {
    expect(weeklyTrend(null)).toBeNull();
    expect(weeklyTrend({ series: days(10, 12).slice(1) })).toBeNull();
    expect(weeklyTrend({ series: days(0, 5) })).toBeNull();
  });
});
