import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import { getAfricasTalkingConfig, getPublicSupabaseConfig } from "@/lib/env";
import { isSandbox, sendSms } from "@/lib/sms/africas-talking";
import { getServerAdminSupabase } from "@/lib/supabase/server-admin";

/** Every answer is `{ result }` (a code the screen turns into words), plus optional facts. Never personal data. */
export const answer = (status: number, result: string, extra: Record<string, unknown> = {}) =>
  Response.json({ result, ...extra }, { status });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

export interface AdminContext {
  /** The signed-in administrator as themselves: every database rule (RLS, recent code, audit) applies. */
  caller: SupabaseClient;
  /** Server-only secret-key client, used only for Supabase Auth account changes. */
  admin: SupabaseClient;
  callerId: string;
}

/**
 * Opens an administrator request: the caller's own session from cookies, then the database's own check
 * (`admin_can_add_people`: platform administrator, active, code sign-in in the last 15 minutes).
 * Returns a Response to send back when the request may not continue.
 */
export async function openAdminRequest(request: NextRequest): Promise<AdminContext | Response> {
  const config = getPublicSupabaseConfig();
  const admin = getServerAdminSupabase();
  if (!config || !admin) return answer(503, "not_configured");
  const caller = createServerClient(config.url, config.publishableKey, {
    cookies: { getAll: () => request.cookies.getAll(), setAll: () => {} },
  });
  const { data: who } = await caller.auth.getUser();
  if (!who.user) return answer(401, "signed_out");
  const allowed = await caller.rpc("admin_can_add_people");
  if (allowed.error) return answer(500, "failed");
  if (allowed.data !== "ok") return answer(403, String(allowed.data));
  return { caller, admin, callerId: who.user.id };
}

/** Maps a database refusal code to an HTTP status. */
export function statusFor(code: string) {
  if (code === "ok") return 200;
  if (code === "not_authorised" || code === "reauth_required") return 403;
  if (code === "not_found" || code === "not_a_member") return 404;
  return 409;
}

/** The ban Supabase Auth applies to suspended, inactive and deleted accounts: no new sign-in, no session refresh. */
export const BAN_FOREVER = "876000h";

/** The current account as the database reports it (platform administrator only). */
export async function readUser(caller: SupabaseClient, userId: string) {
  const { data, error } = await caller.rpc("admin_get_user", { p_user: userId });
  if (error) return null;
  const row = (data as Array<Record<string, unknown>> | null)?.[0];
  return row
    ? {
        fullName: String(row.full_name ?? ""),
        email: (row.email as string | null) ?? null,
        phone: (row.phone_e164 as string | null) ?? null,
        locale: String(row.locale ?? "en"),
        status: String(row.account_status),
        lastSignInAt: (row.last_sign_in_at as string | null) ?? null,
      }
    : null;
}

export function invitationMessage(origin: string) {
  return `AquaSentinel: you have been added. Sign in with this number at ${origin}/sign-in / Umeongezwa kwenye AquaSentinel. Ingia kwa nambari hii.`;
}

/**
 * Sends the invitation SMS through Africa's Talking (sandbox simulator while the username is "sandbox") and records
 * the outcome in the audit log. "sent" means Africa's Talking accepted it, never that the phone received it.
 */
export async function sendInvitation(caller: SupabaseClient, userId: string, phone: string, origin: string) {
  const at = getAfricasTalkingConfig();
  if (!at) {
    await caller.rpc("admin_record_invitation", { p_user: userId, p_outcome: "not_configured" });
    return { sent: false as const, reason: "sms_not_configured" };
  }
  const sent = await sendSms(at, phone, invitationMessage(origin));
  const reason = sent.ok ? null : /not approved/i.test(sent.error) ? "sms_live_not_approved" : "sms_failed";
  await caller.rpc("admin_record_invitation", { p_user: userId, p_outcome: sent.ok ? "sent" : reason });
  return sent.ok ? { sent: true as const, sandbox: isSandbox(at) } : { sent: false as const, reason: reason! };
}
