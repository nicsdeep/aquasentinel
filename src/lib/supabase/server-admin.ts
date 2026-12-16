import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getServerSupabaseConfig } from "@/lib/env";

/**
 * Server-only Supabase client with the secret key, for the SMS routes alone. It calls only the sms_* database
 * functions, which are granted to the service role and nothing else. Never import this from client code.
 */
export function getServerAdminSupabase(): SupabaseClient | null {
  const config = getServerSupabaseConfig();
  if (!config) return null;
  return createClient(config.url, config.secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
}
