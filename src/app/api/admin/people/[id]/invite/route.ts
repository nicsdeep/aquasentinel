import type { NextRequest } from "next/server";
import { answer, isUuid, openAdminRequest, readUser, sendInvitation, statusFor } from "@/lib/admin/admin-route";

/**
 * POST /api/admin/people/:id/invite — resend the invitation (SMS, and email when the account has one) to someone who has never signed in
 * (admin_invitation_check: active, has a number, at most one a minute). The outcome is audited either way.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) return answer(404, "not_found");
  const ctx = await openAdminRequest(request);
  if (ctx instanceof Response) return ctx;
  const { caller } = ctx;

  const check = await caller.rpc("admin_invitation_check", { p_user: id });
  if (check.error) return answer(500, "failed");
  if (check.data !== "ok") return answer(statusFor(String(check.data)), String(check.data));

  const user = await readUser(caller, id);
  if (!user?.phone) return answer(409, "no_phone");
  const sent = await sendInvitation(caller, id, user.phone, user.email, new URL(request.url).origin);
  const went = sent.sent || sent.email === "sent";
  return went ? answer(200, "ok", { invitation: sent }) : answer(502, sent.reason ?? "failed", { invitation: sent });
}
