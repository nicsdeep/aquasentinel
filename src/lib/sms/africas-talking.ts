/**
 * The one Africa's Talking sender, used for sign-in codes and alerts.
 * Sandbox first: with the username "sandbox", messages go to Africa's Talking's online simulator and never reach a real
 * phone. With a live username nothing is sent until the owner sets SMS_LIVE_APPROVED=true (owner decision, 16 Dec 2026).
 * Never log the API key, the message text or the full phone number.
 */

export const AT_SANDBOX_URL = "https://api.sandbox.africastalking.com/version1/messaging";
export const AT_LIVE_URL = "https://api.africastalking.com/version1/messaging";

export interface AtConfig {
  username: string;
  apiKey: string;
  senderId?: string;
  shortcode?: string;
  keyword?: string;
  liveApproved: boolean;
}

/** `status` is Africa's Talking's own word for a refusal (e.g. "UserInBlacklist"), or our short reason when it gave none. */
export type SendResult = { ok: true; messageId: string | null } | { ok: false; error: string; status: string };

export function isSandbox(config: Pick<AtConfig, "username">) {
  return config.username.trim().toLowerCase() === "sandbox";
}

export function endpointFor(config: Pick<AtConfig, "username">) {
  return isSandbox(config) ? AT_SANDBOX_URL : AT_LIVE_URL;
}

interface AtRecipient {
  status?: string;
  statusCode?: number;
  messageId?: string;
}

function recipients(response: unknown): AtRecipient[] {
  const list = (response as { SMSMessageData?: { Recipients?: AtRecipient[] } })?.SMSMessageData?.Recipients;
  return Array.isArray(list) ? list : [];
}

/** Africa's Talking reports each recipient; only "Success" (status code 100–102) counts as accepted for delivery. */
export function atAccepted(response: unknown): boolean {
  const list = recipients(response);
  return list.length > 0 && list.every((r) => r.status === "Success" || (typeof r.statusCode === "number" && r.statusCode >= 100 && r.statusCode <= 102));
}

/** Send one SMS. `to` is E.164 (`+2547…`). */
export async function sendSms(config: AtConfig, to: string, message: string): Promise<SendResult> {
  if (!isSandbox(config) && !config.liveApproved) return { ok: false, error: "Live SMS not approved yet", status: "NotApproved" };
  const form = new URLSearchParams({ username: config.username, to, message });
  // Live only (the sandbox uses its own): the two-way shortcode first, so people can reply; otherwise the sender ID.
  const from = (config.keyword ? undefined : config.shortcode) ?? config.senderId;
  if (from && !isSandbox(config)) form.set("from", from);
  try {
    const res = await fetch(endpointFor(config), {
      method: "POST",
      headers: { apiKey: config.apiKey, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
      signal: AbortSignal.timeout(8000),
    });
    // Some Africa's Talking errors are plain text, not JSON (e.g. "The supplied authentication is invalid").
    const text = await res.text().catch(() => "");
    let data: unknown = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
    if (!res.ok || !atAccepted(data)) {
      const reason =
        recipients(data)[0]?.status ??
        (data as { SMSMessageData?: { Message?: string } } | null)?.SMSMessageData?.Message ??
        `HTTP ${res.status}${text && !data ? `: ${text.slice(0, 120)}` : ""}`;
      return { ok: false, error: `Africa's Talking did not accept the message (${reason})`, status: reason.slice(0, 60) };
    }
    return { ok: true, messageId: recipients(data)[0]?.messageId ?? null };
  } catch {
    return { ok: false, error: "Africa's Talking could not be reached", status: "Unreachable" };
  }
}

/** A reply to a shared shortcode starts with our keyword ("AQUA 1"); the database only needs what follows it. */
export function withoutKeyword(text: string, keyword?: string): string {
  const t = text.trim();
  if (!keyword) return t;
  const k = keyword.trim();
  return t.toUpperCase() === k.toUpperCase() ? "" : t.toUpperCase().startsWith(k.toUpperCase() + " ") ? t.slice(k.length).trim() : t;
}
