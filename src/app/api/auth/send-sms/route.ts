import { getSmsHookConfig } from "@/lib/env";
import { atAccepted, hookError, readPayload, smsMessage, verifySignature } from "@/lib/sms/send-sms-hook";

const AT_ENDPOINT = "https://api.africastalking.com/version1/messaging";

/**
 * POST /api/auth/send-sms — Supabase Auth "Send SMS" hook (HTTPS).
 * Supabase Auth makes, expires and checks the code; this route only delivers it through Africa's Talking.
 * Requests without a valid Supabase signature are refused. The code and API key are never logged.
 */
export async function POST(request: Request) {
  const config = getSmsHookConfig();
  if (!config) return hookError(503, "SMS sending is not configured");

  const body = await request.text();
  const signed = verifySignature(
    config.hookSecret,
    {
      id: request.headers.get("webhook-id"),
      timestamp: request.headers.get("webhook-timestamp"),
      signature: request.headers.get("webhook-signature"),
    },
    body,
  );
  if (!signed) return hookError(401, "Invalid signature");

  let message: { to: string; otp: string } | null = null;
  try {
    message = readPayload(JSON.parse(body));
  } catch {
    message = null;
  }
  if (!message) return hookError(400, "Missing phone number or code");

  const form = new URLSearchParams({ username: config.username, to: message.to, message: smsMessage(message.otp) });
  if (config.senderId) form.set("from", config.senderId);

  try {
    const res = await fetch(AT_ENDPOINT, {
      method: "POST",
      headers: { apiKey: config.apiKey, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
      signal: AbortSignal.timeout(8000),
    });
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok || !atAccepted(data)) {
      console.error("send-sms: Africa's Talking did not accept the message", res.status);
      return hookError(502, "The SMS could not be sent");
    }
  } catch {
    console.error("send-sms: Africa's Talking request failed");
    return hookError(502, "The SMS could not be sent");
  }
  return Response.json({});
}
