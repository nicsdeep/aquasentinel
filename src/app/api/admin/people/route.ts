import type { NextRequest } from "next/server";
import { parseAddUser } from "@/lib/admin/add-user";
import { answer, openAdminRequest, sendInvitation } from "@/lib/admin/admin-route";

/**
 * POST /api/admin/people — "Add user" (platform administrator only).
 * The database decides who may add people (admin_can_add_people / admin_add_member, recent code required, audited);
 * this route only creates the sign-in account, which needs the server's secret key, and, when asked, sends the
 * invitation (SMS, and email when given). No number or email is logged.
 */
export async function POST(request: NextRequest) {
  const ctx = await openAdminRequest(request);
  if (ctx instanceof Response) return ctx;
  const { caller, admin } = ctx;

  const body = await request.json().catch(() => null);
  const parsed = parseAddUser(body);
  if (!parsed.ok) return answer(400, parsed.error);
  const { site, name, phone, email, role } = parsed.value;

  const created = await admin.auth.admin.createUser({
    phone: phone.slice(1),
    phone_confirm: true,
    ...(email ? { email, email_confirm: true } : {}),
    user_metadata: { full_name: name },
    app_metadata: { phone_e164: phone },
  });
  if (created.error || !created.data.user) {
    const taken = created.error?.status === 422 || /already|exists|registered/i.test(created.error?.message ?? "");
    if (!taken) console.error("add-user: account not created", created.error?.status);
    return answer(taken ? 409 : 500, taken ? "already_registered" : "failed");
  }
  const userId = created.data.user.id;

  const added = await caller.rpc("admin_add_member", { p_site: site, p_user: userId, p_role: role });
  if (added.error || added.data !== "ok") {
    // Never leave an account without a site behind.
    await admin.auth.admin.deleteUser(userId);
    return answer(added.data === "reauth_required" ? 403 : 500, added.error ? "failed" : String(added.data));
  }

  const invite = (body as { invite?: unknown })?.invite === true;
  if (!invite) return answer(200, "ok", { userId });
  const sent = await sendInvitation(caller, userId, phone, email ?? null, new URL(request.url).origin);
  return answer(200, "ok", { userId, invitation: sent });
}
