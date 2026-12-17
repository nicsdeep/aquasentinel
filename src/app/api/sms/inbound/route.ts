import { getAfricasTalkingConfig, getSmsCallbackToken } from "@/lib/env";
import { withoutKeyword } from "@/lib/sms/africas-talking";
import { sameToken } from "@/lib/sms/callback-token";
import { getServerAdminSupabase } from "@/lib/supabase/server-admin";

const E164 = /^\+[1-9]\d{7,14}$/;

/**
 * POST /api/sms/inbound?token=… — Africa's Talking incoming message (form fields `from`, `to`, `text`, `id`, `date`).
 * The private token proves the call came from our Africa's Talking callback; when a shortcode is configured, only
 * messages sent to it are accepted. The database decides everything else: the sender must be an active account or a
 * community contact who consented, and acting on an incident needs a staff role. Unknown numbers get nothing.
 * Never logs the number or the text.
 */
export async function POST(request: Request) {
  const token = getSmsCallbackToken();
  const db = getServerAdminSupabase();
  if (!token || !db) return Response.json({ error: "Not configured" }, { status: 503 });
  if (!sameToken(new URL(request.url).searchParams.get("token"), token)) {
    return Response.json({ error: "Not allowed" }, { status: 401 });
  }

  let from = "";
  let to = "";
  let text = "";
  try {
    const form = await request.formData();
    from = String(form.get("from") ?? "").trim();
    to = String(form.get("to") ?? "").trim();
    text = String(form.get("text") ?? "");
  } catch {
    return Response.json({ error: "Expected a form body" }, { status: 400 });
  }
  if (!E164.test(from) || !text.trim()) return Response.json({ error: "Missing sender or text" }, { status: 400 });

  const at = getAfricasTalkingConfig();
  if (at?.shortcode && to !== at.shortcode) return Response.json({ error: "Not our number" }, { status: 400 });
  const body = withoutKeyword(text, at?.keyword);
  if (!body) return Response.json({ handled: false, result: "empty" });

  const { data, error } = await db.rpc("sms_receive", { p_from: from, p_body: body.slice(0, 480) });
  if (error) {
    console.error("sms-inbound: handling failed", error.code);
    return Response.json({ error: "Could not record the message" }, { status: 500 });
  }
  // 200 for every well-formed message, so Africa's Talking does not resend messages we chose to ignore.
  const result = data as { ok?: boolean; result?: string; error?: string } | null;
  return Response.json({ handled: result?.ok === true, result: result?.result ?? result?.error ?? null });
}
