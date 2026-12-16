import { getAfricasTalkingConfig, getSmsHookSecret } from "@/lib/env";
import { sendSms } from "@/lib/sms/africas-talking";
import { hookError, readPayload, smsMessage, verifySignature } from "@/lib/sms/send-sms-hook";

/**
 * POST /api/auth/send-sms — Supabase Auth "Send SMS" hook (HTTPS).
 * Supabase Auth makes, expires and checks the code; this route only delivers it through Africa's Talking
 * (sandbox simulator while the username is "sandbox"). Requests without a valid Supabase signature are refused.
 * The code and API key are never logged.
 */
export async function POST(request: Request) {
  const hookSecret = getSmsHookSecret();
  const at = getAfricasTalkingConfig();
  if (!hookSecret || !at) return hookError(503, "SMS sending is not configured");

  const body = await request.text();
  const signed = verifySignature(
    hookSecret,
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

  const sent = await sendSms(at, message.to, smsMessage(message.otp));
  if (!sent.ok) {
    console.error("send-sms:", sent.error);
    return hookError(502, "The SMS could not be sent");
  }
  return Response.json({});
}
