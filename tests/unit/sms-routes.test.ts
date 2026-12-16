import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("@/lib/supabase/server-admin", () => ({ getServerAdminSupabase: () => ({ rpc }) }));

const atOk = () => Response.json({ SMSMessageData: { Recipients: [{ status: "Success", statusCode: 101, messageId: "ATXid_9" }] } }, { status: 201 });

beforeEach(() => {
  rpc.mockReset();
  vi.stubEnv("AFRICASTALKING_USERNAME", "sandbox");
  vi.stubEnv("AFRICASTALKING_API_KEY", "test-key");
  vi.stubEnv("SMS_CALLBACK_TOKEN", "callback-token-for-tests");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("POST /api/sms/dispatch", () => {
  it("sends each claimed alert and records the outcome", async () => {
    rpc.mockImplementation(async (fn: string) =>
      fn === "sms_claim_outbound"
        ? { data: [{ id: "a", phone: "+254700000001", body: "Alert" }, { id: "b", phone: null, body: "Alert" }], error: null }
        : { data: null, error: null },
    );
    const fetchMock = vi.fn().mockResolvedValue(atOk());
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await import("@/app/api/sms/dispatch/route");
    const res = await POST();
    expect(await res.json()).toEqual({ claimed: 2, sent: 1, pushed: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("sms_record_send", { p_id: "a", p_ok: true, p_provider_id: "ATXid_9", p_error: null });
    expect(rpc).toHaveBeenCalledWith("sms_record_send", { p_id: "b", p_ok: false, p_provider_id: null, p_error: "No verified phone number for this person" });
  });

  it("does nothing when Africa's Talking is not configured", async () => {
    vi.stubEnv("AFRICASTALKING_API_KEY", "");
    const { POST } = await import("@/app/api/sms/dispatch/route");
    expect((await POST()).status).toBe(503);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("POST /api/sms/delivery", () => {
  function report(token: string | null, fields: Record<string, string>) {
    const url = `http://localhost/api/sms/delivery${token === null ? "" : `?token=${token}`}`;
    return new Request(url, { method: "POST", body: new URLSearchParams(fields) });
  }

  it("records a delivery report that carries the private token", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    const { POST } = await import("@/app/api/sms/delivery/route");
    const res = await POST(report("callback-token-for-tests", { id: "ATXid_9", status: "Success" }));
    expect(await res.json()).toEqual({ updated: true });
    expect(rpc).toHaveBeenCalledWith("sms_delivery_report", { p_provider_id: "ATXid_9", p_status: "Success" });
  });

  it("refuses a report without the right token", async () => {
    const { POST } = await import("@/app/api/sms/delivery/route");
    expect((await POST(report("wrong", { id: "x", status: "Success" }))).status).toBe(401);
    expect((await POST(report(null, { id: "x", status: "Success" }))).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses an incomplete report", async () => {
    const { POST } = await import("@/app/api/sms/delivery/route");
    expect((await POST(report("callback-token-for-tests", { id: "x" }))).status).toBe(400);
  });
});
