import { getAfricasTalkingConfig, getVapidConfig } from "@/lib/env";
import { pushToAll, type PushTarget } from "@/lib/push/web-push";
import { sendSms } from "@/lib/sms/africas-talking";
import { getServerAdminSupabase } from "@/lib/supabase/server-admin";

const BATCH = 20;

/**
 * POST /api/sms/dispatch — delivers what the notification engine queued: SMS through Africa's Talking (real sites only;
 * demo sites are never texted) and web push. Called each minute by the database (pg_cron + pg_net) only while
 * something waits. It needs no secret from the caller: it only sends what the database already queued, and each claim
 * is locked so a message is sent once. Outcomes are written back (sms_record_send, push_record); screens update
 * through Realtime.
 */
export async function POST() {
  const at = getAfricasTalkingConfig();
  const vapid = getVapidConfig();
  const db = getServerAdminSupabase();
  if (!db || (!at && !vapid)) return Response.json({ error: "Sending is not configured" }, { status: 503 });

  let claimed = 0;
  let sent = 0;
  if (at) {
    const { data, error } = await db.rpc("sms_claim_outbound", { p_limit: BATCH });
    if (error) {
      console.error("sms-dispatch: claim failed", error.code);
      return Response.json({ error: "Could not read the SMS queue" }, { status: 500 });
    }
    const rows = (data ?? []) as { id: string; phone: string | null; body: string }[];
    claimed = rows.length;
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
  }

  let pushed = 0;
  if (vapid) {
    const { data, error } = await db.rpc("push_claim", { p_limit: 50 });
    if (error) console.error("push-dispatch: claim failed", error.code);
    const rows = (data ?? []) as { id: string; title: string; body: string; url: string; subscriptions: PushTarget[] }[];
    for (const row of rows) {
      const outcome = await pushToAll(vapid, row.subscriptions, { title: row.title, body: row.body, url: row.url });
      if (outcome.ok) pushed += 1;
      const { error: recordError } = await db.rpc("push_record", { p_id: row.id, p_ok: outcome.ok, p_gone: outcome.gone });
      if (recordError) console.error("push-dispatch: record failed", recordError.code);
    }
  }
  return Response.json({ claimed, sent, pushed });
}
