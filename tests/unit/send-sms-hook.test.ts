import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { atAccepted } from "@/lib/sms/africas-talking";
import { readPayload, smsMessage, verifySignature } from "@/lib/sms/send-sms-hook";

const KEY = Buffer.from("test-signing-key-for-unit-tests-only");
const SECRET = `v1,whsec_${KEY.toString("base64")}`;
const NOW = 1_800_000_000;

function sign(id: string, ts: number, body: string, key = KEY) {
  return `v1,${createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest("base64")}`;
}

describe("Send SMS hook signature", () => {
  const body = JSON.stringify({ sms: { otp: "123456", phone: "254700000001" } });
  it("accepts a valid Supabase signature", () => {
    expect(verifySignature(SECRET, { id: "msg_1", timestamp: String(NOW), signature: sign("msg_1", NOW, body) }, body, NOW)).toBe(true);
  });
  it("rejects a changed body, a wrong key and missing headers", () => {
    const sig = sign("msg_1", NOW, body);
    expect(verifySignature(SECRET, { id: "msg_1", timestamp: String(NOW), signature: sig }, body + " ", NOW)).toBe(false);
    expect(verifySignature(SECRET, { id: "msg_1", timestamp: String(NOW), signature: sign("msg_1", NOW, body, Buffer.from("other")) }, body, NOW)).toBe(false);
    expect(verifySignature(SECRET, { id: null, timestamp: String(NOW), signature: sig }, body, NOW)).toBe(false);
  });
  it("rejects old or future timestamps (replay)", () => {
    const old = NOW - 301;
    expect(verifySignature(SECRET, { id: "m", timestamp: String(old), signature: sign("m", old, body) }, body, NOW)).toBe(false);
  });
  it("accepts when one of several signatures matches", () => {
    const sig = `v1,AAAA ${sign("m", NOW, body)}`;
    expect(verifySignature(SECRET, { id: "m", timestamp: String(NOW), signature: sig }, body, NOW)).toBe(true);
  });
});

describe("Send SMS hook payload and message", () => {
  it("sends to the number Supabase names in sms.phone (sign-in and phone change)", () => {
    expect(readPayload({ sms: { otp: "758098", phone: "254733333333" }, user: { phone: "" } })).toEqual({ to: "+254733333333", otp: "758098" });
    expect(readPayload({ sms: { otp: "817756" }, user: { phone: "254711111111" } })).toEqual({ to: "+254711111111", otp: "817756" });
  });
  it("refuses a payload without a number or code", () => {
    expect(readPayload({ sms: { otp: "123456" } })).toBeNull();
    expect(readPayload({ sms: { phone: "254711111111" } })).toBeNull();
  });
  it("uses the bilingual AquaSentinel wording", () => {
    expect(smsMessage("123456")).toBe("AquaSentinel code: 123456. Expires in 5 min. Never share it. / Nambari ya kuingia: 123456. Usimpe mtu.");
  });
  it("counts only Africa's Talking 'Success' as sent", () => {
    expect(atAccepted({ SMSMessageData: { Recipients: [{ status: "Success", statusCode: 101 }] } })).toBe(true);
    expect(atAccepted({ SMSMessageData: { Recipients: [{ status: "InsufficientBalance", statusCode: 405 }] } })).toBe(false);
    expect(atAccepted({ SMSMessageData: { Recipients: [] } })).toBe(false);
    expect(atAccepted(null)).toBe(false);
  });
});

describe("POST /api/auth/send-sms", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  async function call(body: string, signature: string, username = "sandbox") {
    vi.stubEnv("SEND_SMS_HOOK_SECRET", SECRET);
    vi.stubEnv("AFRICASTALKING_USERNAME", username);
    vi.stubEnv("AFRICASTALKING_API_KEY", "test-key");
    const now = Math.floor(Date.now() / 1000);
    const { POST } = await import("@/app/api/auth/send-sms/route");
    return POST(new Request("http://localhost/api/auth/send-sms", {
      method: "POST",
      body,
      headers: { "webhook-id": "m1", "webhook-timestamp": String(now), "webhook-signature": signature || sign("m1", now, body) },
    }));
  }
  it("hands a signed request to the Africa's Talking sandbox and answers Supabase with {}", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ SMSMessageData: { Recipients: [{ status: "Success", statusCode: 101 }] } }, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    const res = await call(JSON.stringify({ sms: { otp: "123456", phone: "254700000001" } }), "");
    expect(res.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.sandbox.africastalking.com/version1/messaging");
    expect(init.headers.apiKey).toBe("test-key");
    expect(String(init.body)).toContain("to=%2B254700000001");
  });
  it("refuses an unsigned request without calling Africa's Talking", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const res = await call(JSON.stringify({ sms: { otp: "1", phone: "2547" } }), "v1,bad");
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("reports a failed send to Supabase (e.g. no balance)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ SMSMessageData: { Recipients: [{ status: "InsufficientBalance", statusCode: 405 }] } })));
    const res = await call(JSON.stringify({ sms: { otp: "123456", phone: "254700000001" } }), "");
    expect(res.status).toBe(502);
    expect((await res.json()).error.message).toBe("The SMS could not be sent");
  });
  it("sends nothing through a live account until the owner approves live SMS", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const res = await call(JSON.stringify({ sms: { otp: "123456", phone: "254700000001" } }), "", "aquasentinel");
    expect(res.status).toBe(502);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
