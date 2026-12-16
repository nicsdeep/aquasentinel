import type { NextRequest } from "next/server";
import { parseAddUser } from "@/lib/admin/add-user";
import { answer, isUuid, openAdminRequest, readUser, statusFor } from "@/lib/admin/admin-route";

type Params = { params: Promise<{ id: string }> };

/**
 * PATCH /api/admin/people/:id — "Edit user": name, mobile number, email and role (platform administrator only).
 * Order: role (the database guards the last administrator), name (database), then the sign-in contact details
 * (Supabase Auth, secret key; a verified number is copied to the profile by the database). The final state is read
 * back; if a later step fails, the answer says which steps were already saved.
 */
export async function PATCH(request: NextRequest, { params }: Params) {
  const { id } = await params;
  if (!isUuid(id)) return answer(404, "not_found");
  const ctx = await openAdminRequest(request);
  if (ctx instanceof Response) return ctx;
  const { caller, admin } = ctx;

  const parsed = parseAddUser(await request.json().catch(() => null));
  if (!parsed.ok) return answer(400, parsed.error);
  const { site, name, phone, email, role } = parsed.value;

  const before = await readUser(caller, id);
  if (!before) return answer(404, "not_found");
  if (before.status === "deleted") return answer(409, "deleted");
  if (before.email && !email) return answer(400, "email_cannot_be_removed");

  const members = await caller.rpc("admin_list_users", { p_site: site });
  const currentRole = (members.data as Array<{ user_id: string; role: string }> | null)?.find((m) => m.user_id === id)?.role;
  if (!currentRole) return answer(404, "not_a_member");

  const saved: string[] = [];
  if (currentRole !== role) {
    const r = await caller.rpc("admin_set_member_role", { p_site: site, p_user: id, p_role: role });
    if (r.error || r.data !== "ok") return answer(r.error ? 500 : statusFor(String(r.data)), r.error ? "failed" : String(r.data), { saved });
    saved.push("role");
  }
  if (before.fullName !== name) {
    const r = await caller.rpc("admin_update_profile", { p_user: id, p_full_name: name, p_locale: before.locale });
    if (r.error || r.data !== "ok") return answer(r.error ? 500 : statusFor(String(r.data)), r.error ? "failed" : String(r.data), { saved });
    saved.push("name");
  }
  const contact: string[] = [];
  if (before.phone !== phone) contact.push("phone");
  if (email && before.email !== email) contact.push("email");
  if (contact.length) {
    const u = await admin.auth.admin.updateUserById(id, {
      ...(contact.includes("phone") ? { phone: phone.slice(1), phone_confirm: true } : {}),
      ...(contact.includes("email") ? { email: email!, email_confirm: true } : {}),
    });
    if (u.error) {
      const taken = u.error.status === 422 || /already|exists|registered/i.test(u.error.message);
      return answer(taken ? 409 : 502, taken ? "already_registered" : "auth_sync_failed", { saved });
    }
    await caller.rpc("admin_record_contact_change", { p_user: id, p_fields: contact });
    saved.push(...contact);
  }

  // Verify what the database now holds.
  const after = await readUser(caller, id);
  const ok = after && after.fullName === name && after.phone === phone && (!email || after.email === email);
  if (!ok) return answer(500, "not_saved", { saved });
  return answer(200, saved.length ? "ok" : "unchanged", { saved });
}

/**
 * DELETE /api/admin/people/:id — safe deletion. The database anonymises and blocks the profile and keeps every linked
 * record (admin_delete_user, audited with what was kept); Supabase Auth then soft-deletes the sign-in account, which
 * blocks sign-in and frees the number and email. Nothing that history points to is removed.
 */
export async function DELETE(request: NextRequest, { params }: Params) {
  const { id } = await params;
  if (!isUuid(id)) return answer(404, "not_found");
  const ctx = await openAdminRequest(request);
  if (ctx instanceof Response) return ctx;
  const { caller, admin } = ctx;

  const r = await caller.rpc("admin_delete_user", { p_user: id });
  if (r.error) return answer(500, "failed");
  if (r.data !== "ok") return answer(statusFor(String(r.data)), String(r.data));

  const del = await admin.auth.admin.deleteUser(id, true);
  if (del.error) {
    const existing = await admin.auth.admin.getUserById(id);
    const alreadyGone = !existing.error && !!(existing.data.user as { deleted_at?: string | null } | null)?.deleted_at;
    if (!alreadyGone) return answer(502, "auth_sync_failed", { saved: ["database"] });
  }
  const after = await readUser(caller, id);
  if (after?.status !== "deleted") return answer(500, "not_saved");
  return answer(200, "ok");
}
