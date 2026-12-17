/**
 * Central, typed access to runtime configuration.
 * Never read process.env directly elsewhere — add it here so every variable is documented
 * (see docs/ENVIRONMENTS.md and .env.example).
 */

export type AppEnvironment = "local" | "development" | "production";

const APP_ENVIRONMENTS: readonly AppEnvironment[] = ["local", "development", "production"];

export function getAppEnvironment(value = process.env.NEXT_PUBLIC_APP_ENV): AppEnvironment {
  return APP_ENVIRONMENTS.includes(value as AppEnvironment) ? (value as AppEnvironment) : "local";
}

/** Public Supabase settings. The publishable key is safe in the browser ONLY because RLS is enforced. */
export function getPublicSupabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) return null;
  return { url, publishableKey };
}

/** Build metadata injected by Vercel (or CI). Used to verify which commit is live. */
export function getBuildInfo() {
  return {
    commitSha: process.env.GIT_COMMIT_SHA || process.env.VERCEL_GIT_COMMIT_SHA || "unknown",
    vercelEnv: process.env.VERCEL_ENV || "none",
  };
}

/**
 * Africa's Talking, for all SMS (sign-in codes and alerts). Server-only, never NEXT_PUBLIC_.
 * Username "sandbox" sends to the Africa's Talking simulator only; a live username sends nothing until
 * SMS_LIVE_APPROVED=true (owner's approval).
 */
export function getAfricasTalkingConfig() {
  // Trimmed: a pasted key or username with a stray space would otherwise fail authentication.
  const username = process.env.AFRICASTALKING_USERNAME?.trim();
  const apiKey = process.env.AFRICASTALKING_API_KEY?.trim();
  if (!username || !apiKey) return null;
  return {
    username,
    apiKey,
    senderId: process.env.AFRICASTALKING_SENDER_ID?.trim() || undefined,
    // Two-way number (shortcode) people can reply to; when set, live messages are sent from it so replies come back.
    shortcode: process.env.AFRICASTALKING_SHORTCODE?.trim() || undefined,
    // Keyword on a shared shortcode (e.g. "AQUA" on 20880): replies start with it; alerts are then not sent from the
    // shared shortcode, which belongs to many companies, but from the sender ID (or Africa's Talking's default).
    keyword: process.env.AFRICASTALKING_KEYWORD?.trim() || undefined,
    liveApproved: process.env.SMS_LIVE_APPROVED?.trim() === "true",
  };
}

/** Secret Supabase signs the Send SMS hook with (`v1,whsec_…`). */
export function getSmsHookSecret() {
  return process.env.SEND_SMS_HOOK_SECRET || null;
}

/** Token Africa's Talking must send back on delivery reports (`?token=`); it does not sign its callbacks. */
export function getSmsCallbackToken() {
  return process.env.SMS_CALLBACK_TOKEN || null;
}

/** Server-only Supabase access for the SMS routes (secret key; bypasses RLS, used only for the sms_* functions). */
export function getServerSupabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secretKey) return null;
  return { url, secretKey };
}

/** Public half of the web-push (VAPID) key pair; safe in the browser. */
export function getPublicVapidKey() {
  return process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || null;
}

/** Web push (VAPID). Server-only private key; the subject is a contact the push services can reach. */
export function getVapidConfig() {
  const publicKey = getPublicVapidKey();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject: process.env.VAPID_SUBJECT?.trim() || "https://ifsl.vercel.app" };
}
