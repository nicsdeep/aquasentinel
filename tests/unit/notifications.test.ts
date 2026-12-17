import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { placeholders, pushState, renderSample, smsParts, smsState, toE164 } from "@/lib/comms/messages";
import { groupEvents } from "@/components/comms/sent-tab";

const rpc = vi.fn();
vi.mock("@/lib/supabase/server-admin", () => ({ getServerAdminSupabase: () => ({ rpc }) }));
const sendNotification = vi.fn();
vi.mock("web-push", () => ({ default: { sendNotification: (...a: unknown[]) => sendNotification(...a) } }));

beforeEach(() => {
  rpc.mockReset();
  sendNotification.mockReset();
  vi.stubEnv("SMS_CALLBACK_TOKEN", "callback-token-for-tests");
  vi.stubEnv("AFRICASTALKING_USERNAME", "aquasentinel");
  vi.stubEnv("AFRICASTALKING_API_KEY", "test-key");
  vi.stubEnv("AFRICASTALKING_SHORTCODE", "12345");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Honest delivery wording", () => {
  it("says Delivered only when the provider confirmed a real SMS", () => {
    expect(smsState({ status: "delivered", is_simulated: false }).label).toBe("Delivered");
    expect(smsState({ status: "delivered", is_simulated: true }).label).toBe("Sent");
    expect(smsState({ status: "sent", is_simulated: false }).label).toBe("Sent");
    expect(smsState({ status: "queued", is_simulated: false }).label).toBe("Queued");
    expect(smsState({ status: "failed", is_simulated: false }).label).toBe("Failed");
    expect(smsState({ status: "sent", is_simulated: false, channel: "app" }).label).toBe("Shown in app");
  });
  it("never reports a push as delivered", () => {
    expect(pushState("sent")?.label).toBe("Sent");
    expect(pushState("pending")?.label).toBe("Queued");
    expect(pushState("none")).toBeNull();
  });
  it("counts SMS parts and fills sample placeholders", () => {
    expect(smsParts("a".repeat(160)).parts).toBe(1);
    expect(smsParts("a".repeat(161)).parts).toBe(2);
    expect(smsParts("💧".repeat(71)).parts).toBe(2);
    expect(placeholders("{reference} at {site}: {reference}")).toEqual(["reference", "site"]);
    expect(renderSample("{reference} {unknown}")).toBe("AS-0042 ");
  });
  it("normalises Kenyan numbers and rejects others", () => {
    expect(toE164("0712 345 678")).toBe("+254712345678");
    expect(toE164("254112345678")).toBe("+254112345678");
    expect(toE164("+447700900123")).toBe("+447700900123");
    expect(toE164("12345")).toBeNull();
  });
  it("groups an event's recipients and counts only in-app reads", () => {
    const base = { event_id: "e1", event_type: "incident_detected", title: "AS-1: Pump", created_at: "2026-12-17T08:00:00Z", acknowledged_at: null, push_status: "none", creator: null };
    const [e] = groupEvents([
      { ...base, locale: "en", audience: "operator", read_at: "x", channels: ["inapp", "sms"], sms: [{ status: "delivered", is_simulated: false, channel: "sms" }] },
      { ...base, locale: "sw", audience: "community", read_at: null, channels: ["sms"], sms: [{ status: "failed", is_simulated: false, channel: "sms" }] },
    ]);
    expect(e).toMatchObject({ recipients: 2, inApp: 1, read: 1, audiences: ["operator", "community"], sms: { Delivered: 1, Failed: 1 } });
  });
});

describe("POST /api/sms/inbound", () => {
  const incoming = (token: string | null, fields: Record<string, string>) =>
    new Request(`http://localhost/api/sms/inbound${token === null ? "" : `?token=${token}`}`, { method: "POST", body: new URLSearchParams(fields) });

  it("hands a reply to the database and never decides permissions itself", async () => {
    rpc.mockResolvedValue({ data: { ok: true, result: "water_status" }, error: null });
    const { POST } = await import("@/app/api/sms/inbound/route");
    const res = await POST(incoming("callback-token-for-tests", { from: "+254711000001", to: "12345", text: "MAJI", id: "x" }));
    expect(await res.json()).toEqual({ handled: true, result: "water_status" });
    expect(rpc).toHaveBeenCalledWith("sms_receive", { p_from: "+254711000001", p_body: "MAJI" });
  });
  it("refuses calls without the private token", async () => {
    const { POST } = await import("@/app/api/sms/inbound/route");
    expect((await POST(incoming("wrong", { from: "+254711000001", to: "12345", text: "1" }))).status).toBe(401);
    expect((await POST(incoming(null, { from: "+254711000001", to: "12345", text: "1" }))).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("ignores messages to another number and malformed senders", async () => {
    const { POST } = await import("@/app/api/sms/inbound/route");
    expect((await POST(incoming("callback-token-for-tests", { from: "+254711000001", to: "99999", text: "1" }))).status).toBe(400);
    expect((await POST(incoming("callback-token-for-tests", { from: "0711", to: "12345", text: "1" }))).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("answers 200 for a sender the database ignores, so the provider does not resend", async () => {
    rpc.mockResolvedValue({ data: { ok: false, error: "unknown_sender" }, error: null });
    const { POST } = await import("@/app/api/sms/inbound/route");
    const res = await POST(incoming("callback-token-for-tests", { from: "+254799999999", to: "12345", text: "hi" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ handled: false, result: "unknown_sender" });
  });
});

describe("Push dispatch", () => {
  it("sends pending pushes, records them and removes expired subscriptions", async () => {
    vi.stubEnv("AFRICASTALKING_API_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", "pub");
    vi.stubEnv("VAPID_PRIVATE_KEY", "priv");
    rpc.mockImplementation(async (fn: string) =>
      fn === "push_claim"
        ? { data: [{ id: "n1", title: "AS-1", body: "Pump", url: "/dashboard", subscriptions: [
            { endpoint: "https://push.example/a", p256dh: "k", auth: "a" }, { endpoint: "https://push.example/gone", p256dh: "k", auth: "a" }] }], error: null }
        : { data: null, error: null },
    );
    sendNotification.mockImplementation(async (sub: { endpoint: string }) => {
      if (sub.endpoint.endsWith("gone")) throw Object.assign(new Error("Gone"), { statusCode: 410 });
      return { statusCode: 201 };
    });
    const { POST } = await import("@/app/api/sms/dispatch/route");
    expect(await (await POST()).json()).toEqual({ claimed: 0, sent: 0, pushed: 1 });
    expect(rpc).toHaveBeenCalledWith("push_record", { p_id: "n1", p_ok: true, p_gone: ["https://push.example/gone"] });
  });
});

describe("Notification architecture (permanent rule)", () => {
  const dir = "supabase/migrations";
  const files = readdirSync(dir).sort();
  const engine = files.findIndex((f) => f.endsWith("_notifications.sql"));

  it("has one engine migration", () => {
    expect(engine).toBeGreaterThan(-1);
  });
  it("later migrations notify only through _notify(), never by writing messages directly", () => {
    // Redefining the engine's own internals (_notify, _queue_sms, and _handle_reply, the one two-way reply handler that
    // logs each inbound reply) is engine maintenance, not a module bypassing it.
    const engineInternals = /create\s+or\s+replace\s+function\s+public\.(_notify|_queue_sms|_handle_reply)\([\s\S]*?\n\$(function)?\$;/g;
    for (const f of files.slice(engine + 1)) {
      const sql = readFileSync(join(dir, f), "utf8").toLowerCase().replace(engineInternals, "");
      expect(sql, f).not.toMatch(/_send_sms\(|_queue_sms\(|insert\s+into\s+public\.(sms_messages|notifications)\b/);
    }
  });
  it("app code never writes notifications or SMS rows itself", () => {
    const walk = (d: string): string[] =>
      readdirSync(d, { withFileTypes: true }).flatMap((e) =>
        e.name === "_parked" ? [] : e.isDirectory() ? walk(join(d, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [join(d, e.name)] : []);
    for (const f of walk("src")) {
      const code = readFileSync(f, "utf8");
      expect(code, f).not.toMatch(/from\("(notifications|sms_messages)"\)\s*\.\s*(insert|update|upsert|delete)/);
    }
  });
});
