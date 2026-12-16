import { createServerClient } from "@supabase/ssr";
import type { NextRequest } from "next/server";
import { parseAddUser } from "@/lib/admin/add-user";
import { getPublicSupabaseConfig } from "@/lib/env";
import { getServerAdminSupabase } from "@/lib/supabase/server-admin";

const answer = (status: number, result: string) => Response.json({ result }, { status });

/**
 * POST /api/admin/people — "Add user" from the People console (platform administrator only).
 * The database decides who may add people (admin_can_add_people / admin_add_member, recent code required, audited);
 * this route only creates the sign-in account, which needs the server's secret key. No number or email is logged.
 */
export async function POST(request: NextRequest) {
  const config = getPublicSupabaseConfig();
  const admin = getServerAdminSupabase();
  if (!config || !admin) return answer(503, "not_configured");

  // The caller, as themselves (their session cookie), so every database rule applies to them.
  const caller = createServerClient(config.url, config.publishableKey, {
    cookies: { getAll: () => request.cookies.getAll(), setAll: () => {} },
  });
  const { data: who } = await caller.auth.getUser();
  if (!who.user) return answer(401, "signed_out");

  const allowed = await caller.rpc("admin_can_add_people");
  if (allowed.error) return answer(500, "failed");
  if (allowed.data !== "ok") return answer(403, String(allowed.data));

  const parsed = parseAddUser(await request.json().catch(() => null));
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

  const added = await caller.rpc("admin_add_member", { p_site: site, p_user: created.data.user.id, p_role: role });
  if (added.error || added.data !== "ok") {
    // Never leave an account without a site behind.
    await admin.auth.admin.deleteUser(created.data.user.id);
    return answer(added.data === "reauth_required" ? 403 : 500, added.error ? "failed" : String(added.data));
  }
  return answer(200, "ok");
}
