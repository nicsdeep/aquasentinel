import { timingSafeEqual } from "node:crypto";
import { getSmsCallbackToken } from "@/lib/env";
import { getServerAdminSupabase } from "@/lib/supabase/server-admin";

function sameToken(given: string | null, expected: string) {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * POST /api/sms/delivery?token=… — Africa's Talking delivery report (form fields `id`, `status`).
 * Africa's Talking does not sign its callbacks, so the URL carries a private token, and only a message already
 * marked "sent" with the same Africa's Talking id can change. "Success" is the only way an SMS becomes "Delivered".
 */
export async function POST(request: Request) {
  const token = getSmsCallbackToken();
  const db = getServerAdminSupabase();
  if (!token || !db) return Response.json({ error: "Not configured" }, { status: 503 });
  if (!sameToken(new URL(request.url).searchParams.get("token"), token)) {
    return Response.json({ error: "Not allowed" }, { status: 401 });
  }

  let id = "";
  let status = "";
  try {
    const form = await request.formData();
    id = String(form.get("id") ?? "");
    status = String(form.get("status") ?? "");
  } catch {
    return Response.json({ error: "Expected a form body" }, { status: 400 });
  }
  if (!id || !status) return Response.json({ error: "Missing id or status" }, { status: 400 });

  const { data, error } = await db.rpc("sms_delivery_report", { p_provider_id: id, p_status: status });
  if (error) {
    console.error("sms-delivery: update failed", error.code);
    return Response.json({ error: "Could not record the report" }, { status: 500 });
  }
  // Always 200 for a well-formed report, so Africa's Talking does not retry reports we chose to ignore.
  return Response.json({ updated: data === true });
}
