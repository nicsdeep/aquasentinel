import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getServerSupabaseConfig } from "@/lib/env";

/**
 * Server-only Supabase client with the secret key. Used by the SMS routes (the sms_* database functions, granted to
 * the service role only) and by the user-management routes for Supabase Auth account changes, always after the
 * database has authorised the signed-in administrator. Never import this from client code.
 */
export function getServerAdminSupabase(): SupabaseClient | null {
  const config = getServerSupabaseConfig();
  if (!config) return null;
  return createClient(config.url, config.secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
}
