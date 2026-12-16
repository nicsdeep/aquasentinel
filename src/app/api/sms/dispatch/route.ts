import { getAfricasTalkingConfig } from "@/lib/env";
import { sendSms } from "@/lib/sms/africas-talking";
import { getServerAdminSupabase } from "@/lib/supabase/server-admin";

const BATCH = 20;

/**
 * POST /api/sms/dispatch — sends alert SMS the database has queued (real sites only; demo sites are never texted).
 * Called each minute by the database (pg_cron + pg_net) only while alerts are waiting. It needs no secret from the
 * caller: it only sends what the database already queued, and each claim is locked so a message is sent once.
 * Outcomes are written back through sms_record_send; the Messages panel updates through Realtime.
 */
export async function POST() {
  const at = getAfricasTalkingConfig();
  const db = getServerAdminSupabase();
  if (!at || !db) return Response.json({ error: "SMS sending is not configured" }, { status: 503 });

  const { data, error } = await db.rpc("sms_claim_outbound", { p_limit: BATCH });
  if (error) {
    console.error("sms-dispatch: claim failed", error.code);
    return Response.json({ error: "Could not read the SMS queue" }, { status: 500 });
  }

  const rows = (data ?? []) as { id: string; phone: string | null; body: string }[];
  let sent = 0;
  for (const row of rows) {
    const result = row.phone
      ? await sendSms(at, row.phone, row.body)
      : ({ ok: false, error: "No verified phone number for this person" } as const);
    if (result.ok) sent += 1;
    const { error: recordError } = await db.rpc("sms_record_send", {
      p_id: row.id,
      p_ok: result.ok,
      p_provider_id: result.ok ? result.messageId : null,
      p_error: result.ok ? null : result.error,
    });
    if (recordError) console.error("sms-dispatch: record failed", recordError.code);
  }
  return Response.json({ claimed: rows.length, sent });
}
