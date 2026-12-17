import { afterEach, describe, expect, it, vi } from "vitest";
import { AT_LIVE_URL, AT_SANDBOX_URL, endpointFor, sendSms, withoutKeyword } from "@/lib/sms/africas-talking";

const ok = () => Response.json({ SMSMessageData: { Recipients: [{ status: "Success", statusCode: 101, messageId: "ATXid_1" }] } }, { status: 201 });

describe("Africa's Talking sender", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses the sandbox endpoint for the sandbox username, the live endpoint otherwise", () => {
    expect(endpointFor({ username: "sandbox" })).toBe(AT_SANDBOX_URL);
    expect(endpointFor({ username: "Sandbox " })).toBe(AT_SANDBOX_URL);
    expect(endpointFor({ username: "aquasentinel" })).toBe(AT_LIVE_URL);
  });

  it("sends in the sandbox without live approval and returns the message id", async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok());
    vi.stubGlobal("fetch", fetchMock);
    const res = await sendSms({ username: "sandbox", apiKey: "k", senderId: "AQUA", liveApproved: false }, "+254700000001", "Hi");
    expect(res).toEqual({ ok: true, messageId: "ATXid_1" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(AT_SANDBOX_URL);
    expect(String(init.body)).not.toContain("from=");
  });

  it("refuses a live send until SMS_LIVE_APPROVED, without calling Africa's Talking", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const res = await sendSms({ username: "aquasentinel", apiKey: "k", liveApproved: false }, "+254700000001", "Hi");
    expect(res).toEqual({ ok: false, error: "Live SMS not approved yet", status: "NotApproved" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends live with the sender ID once approved", async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok());
    vi.stubGlobal("fetch", fetchMock);
    const res = await sendSms({ username: "aquasentinel", apiKey: "k", senderId: "AQUA", liveApproved: true }, "+254700000001", "Hi");
    expect(res.ok).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toBe(AT_LIVE_URL);
    expect(String(fetchMock.mock.calls[0][1].body)).toContain("from=AQUA");
  });

  it("reports a refused message or a network failure as not sent", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ SMSMessageData: { Recipients: [{ status: "InvalidPhoneNumber", statusCode: 403 }] } })));
    expect(await sendSms({ username: "sandbox", apiKey: "k", liveApproved: false }, "+1", "Hi")).toEqual({ ok: false, error: "Africa's Talking did not accept the message (InvalidPhoneNumber)", status: "InvalidPhoneNumber" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("The supplied authentication is invalid", { status: 401 })));
    expect(await sendSms({ username: "sandbox", apiKey: "k", liveApproved: false }, "+1", "Hi")).toEqual({
      ok: false,
      error: "Africa's Talking did not accept the message (HTTP 401: The supplied authentication is invalid)",
      status: "HTTP 401: The supplied authentication is invalid",
    });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));
    expect((await sendSms({ username: "sandbox", apiKey: "k", liveApproved: false }, "+1", "Hi")).ok).toBe(false);
  });

  it("removes the shared-shortcode keyword from a reply, and nothing else", () => {
    expect(withoutKeyword("AQUA 1", "AQUA")).toBe("1");
    expect(withoutKeyword("  aqua   Maji ni machafu ", "AQUA")).toBe("Maji ni machafu");
    expect(withoutKeyword("AQUA", "AQUA")).toBe("");
    expect(withoutKeyword("AQUARIUS 1", "AQUA")).toBe("AQUARIUS 1");
    expect(withoutKeyword("1", undefined)).toBe("1");
  });

  it("never sends alerts from a shared shortcode when a keyword is set", async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok());
    vi.stubGlobal("fetch", fetchMock);
    await sendSms({ username: "aquasentinel", apiKey: "k", shortcode: "20880", keyword: "AQUA", liveApproved: true }, "+254700000001", "Hi");
    expect(String(fetchMock.mock.calls[0][1].body)).not.toContain("from=");
  });
});
