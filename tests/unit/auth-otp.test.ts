import { describe, expect, it } from "vitest";
import { COPY, COUNTRIES, errorKind, formatPhone, isEmail, isUnknownAccountError, mmss, toE164 } from "@/lib/auth/copy";
import { WORKSPACES, communityMessage, previewRole } from "@/lib/auth/workspace-preview";

const KE = COUNTRIES[0];

describe("phone numbers", () => {
  it("defaults to Kenya", () => expect(KE.dial).toBe("254"));
  it.each([
    ["712345678", "+254712345678"],
    ["0712 345 678", "+254712345678"],
    ["+254 712 345 678", "+254712345678"],
    ["254712345678", "+254712345678"],
    ["0110 123 456", "+254110123456"],
  ])("normalises %s to E.164", (input, out) => expect(toE164(input, KE)).toBe(out));
  it.each(["", "12345", "0712", "07123456789", "0012345678"])("rejects %s", (input) => expect(toE164(input, KE)).toBeNull());
  it("formats for display", () => expect(formatPhone("+254712345678")).toBe("+254 712 345 678"));
});

describe("sign-in helpers", () => {
  it("validates email", () => {
    expect(isEmail("name@example.com")).toBe(true);
    expect(isEmail("name@")).toBe(false);
  });
  it("formats the countdown", () => {
    expect(mmss(300)).toBe("05:00");
    expect(mmss(292)).toBe("04:52");
    expect(mmss(-3)).toBe("00:00");
  });
  it("hides unregistered-account errors (no account enumeration)", () => {
    expect(isUnknownAccountError("Signups not allowed for otp")).toBe(true);
    expect(isUnknownAccountError("For security purposes, you can only request this after 42 seconds.")).toBe(false);
  });
  it("classifies errors without echoing server text", () => {
    expect(errorKind("Token has expired or is invalid")).toBe("invalid");
    expect(errorKind("For security purposes, you can only request this after 42 seconds.")).toBe("rate");
    expect(errorKind("Failed to fetch")).toBe("network");
  });
  it("has every English string in Kiswahili", () => {
    expect(Object.keys(COPY.sw).sort()).toEqual(Object.keys(COPY.en).sort());
    expect(Object.keys(COPY.sw.errors).sort()).toEqual(Object.keys(COPY.en.errors).sort());
  });
});

describe("workspace preview", () => {
  it("offers the four administrator categories, then service and community workspaces", () =>
    expect(WORKSPACES.map((w) => w.key)).toEqual(["admin", "county", "company", "committee", "operator", "technician", "customer", "community"]));
  it("never maps a preview to the administrator role unless it is the admin's own workspace", () => {
    expect(previewRole("admin", "admin")).toBe("admin");
    expect(previewRole("operator", "admin")).toBe("operator");
    expect(previewRole("technician", "admin")).toBe("technician");
    expect(previewRole("customer", "admin")).toBeNull();
    expect(previewRole("community", "admin")).toBeNull();
  });
  it("writes community messages in English and Kiswahili that fit one SMS", () => {
    for (const s of ["normal", "warning", "needs_attention", "offline"] as const) {
      const m = communityMessage(s, "Ngomano");
      expect(m.en).toContain("Ngomano");
      expect(m.sw).toContain("Ngomano");
      expect(m.en.length).toBeLessThanOrEqual(160);
      expect(m.sw.length).toBeLessThanOrEqual(160);
    }
  });
});
