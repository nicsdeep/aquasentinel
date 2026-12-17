import type { NextRequest } from "next/server";
import { answer, isUuid, openAdminRequest } from "@/lib/admin/admin-route";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * POST /api/admin/customers/:id/access — give a farmer or household their own sign-in account (platform administrator,
 * recent code; owner's request 17 Dec 2026). The account is created with the customer's own number on record and an
 * optional email, then linked by the database (admin_customer_link: checks and audits). If the link is refused the
 * new account is removed, so no account is left without a customer. They then sign in with a code like everyone else
 * and see only their own water, meter, bills and payments. No number or email is logged.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) return answer(404, "not_found");
  const ctx = await openAdminRequest(request);
  if (ctx instanceof Response) return ctx;
  const { caller, admin } = ctx;

  const body = (await request.json().catch(() => null)) as { email?: unknown } | null;
  const email = typeof body?.email === "string" && body.email.trim() ? body.email.trim().toLowerCase() : null;
  if (email && (!EMAIL.test(email) || email.length > 120)) return answer(400, "invalid_email");

  const { data: customer, error } = await caller.from("customers").select("full_name, phone_e164, profile_id").eq("id", id).maybeSingle();
  if (error) return answer(500, "failed");
  if (!customer) return answer(404, "not_found");
  if (customer.profile_id) return answer(409, "already_linked");
  const phone = customer.phone_e164 as string | null;
  if (!phone && !email) return answer(400, "phone_or_email_required");

  const created = await admin.auth.admin.createUser({
    ...(phone ? { phone: phone.slice(1), phone_confirm: true } : {}),
    ...(email ? { email, email_confirm: true } : {}),
    user_metadata: { full_name: customer.full_name },
    ...(phone ? { app_metadata: { phone_e164: phone } } : {}),
  });
  if (created.error || !created.data.user) {
    const taken = created.error?.status === 422 || /already|exists|registered/i.test(created.error?.message ?? "");
    if (!taken) console.error("customer-access: account not created", created.error?.status);
    return answer(taken ? 409 : 500, taken ? "already_registered" : "failed");
  }
  const userId = created.data.user.id;

  const linked = await caller.rpc("admin_customer_link", { p_customer: id, p_profile: userId });
  if (linked.error || linked.data !== "ok") {
    await admin.auth.admin.deleteUser(userId);
    return answer(linked.data === "reauth_required" ? 403 : 500, linked.error ? "failed" : String(linked.data));
  }
  return answer(200, "ok", { userId });
}
