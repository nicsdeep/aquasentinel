import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Supabase Auth "Send SMS" hook → Africa's Talking (sender in ./africas-talking.ts).
 * Supabase Auth creates, expires and checks every sign-in code; this module only proves the request came from
 * Supabase (Standard Webhooks signature) and hands the code to Africa's Talking for delivery.
 * Never log the code, the API key or the full phone number.
 */

/** Signatures older or newer than this are refused (replay protection). */
export const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

/** Same wording as the local template in supabase/config.toml (English + Kiswahili). */
export function smsMessage(otp: string) {
  return `AquaSentinel code: ${otp}. Expires in 5 min. Never share it. / Nambari ya kuingia: ${otp}. Usimpe mtu.`;
}

/**
 * Verify a Standard Webhooks signature (the scheme Supabase Auth hooks use).
 * `secret` is the value Supabase shows, `v1,whsec_<base64>`; signed content is `${id}.${timestamp}.${body}`.
 */
export function verifySignature(
  secret: string,
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  body: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature) return false;
  const ts = Number(timestamp);
  if (!Number.isInteger(ts) || Math.abs(nowSeconds - ts) > SIGNATURE_TOLERANCE_SECONDS) return false;
  const key = Buffer.from(secret.replace(/^v1,/, "").replace(/^whsec_/, ""), "base64");
  if (key.length === 0) return false;
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest();
  // The header may carry several space-separated signatures ("v1,<base64> v1,<base64>").
  return signature.split(" ").some((part) => {
    const [version, value] = part.split(",");
    if (version !== "v1" || !value) return false;
    const given = Buffer.from(value, "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

export interface HookPayload {
  user?: { phone?: string | null };
  sms?: { otp?: string | null; phone?: string | null };
}

/** Recipient in E.164 (`+2547…`) and the 6-digit code, or null when the payload is not usable. */
export function readPayload(payload: HookPayload): { to: string; otp: string } | null {
  const phone = (payload.sms?.phone || payload.user?.phone || "").replace(/[^\d]/g, "");
  const otp = payload.sms?.otp ?? "";
  if (!/^\d{8,15}$/.test(phone) || !/^\d{4,10}$/.test(otp)) return null;
  return { to: `+${phone}`, otp };
}

/** The JSON error shape Supabase Auth hooks expect. */
export function hookError(httpCode: number, message: string) {
  return Response.json({ error: { http_code: httpCode, message } }, { status: httpCode });
}
