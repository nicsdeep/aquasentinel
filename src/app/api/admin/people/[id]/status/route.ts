import type { NextRequest } from "next/server";
import { answer, BAN_FOREVER, isUuid, openAdminRequest, readUser, statusFor } from "@/lib/admin/admin-route";

const STATUSES = ["active", "suspended", "inactive"] as const;

/**
 * POST /api/admin/people/:id/status — suspend, make inactive or reactivate (platform administrator only).
 * The database changes first (admin_set_account_status: no self-change, never the last administrator, audited);
 * from that moment every protected read and action is refused, even in a session that is still open. Supabase Auth
 * then bans or unbans the sign-in account, so no new sign-in or session refresh is possible. Repeating the request
 * is safe: it finishes a sync that failed half-way.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) return answer(404, "not_found");
  const ctx = await openAdminRequest(request);
  if (ctx instanceof Response) return ctx;
  const { caller, admin } = ctx;

  const status = ((await request.json().catch(() => null)) as { status?: string } | null)?.status;
  if (!STATUSES.includes(status as (typeof STATUSES)[number])) return answer(400, "invalid_status");

  const r = await caller.rpc("admin_set_account_status", { p_user: id, p_status: status });
  if (r.error) return answer(500, "failed");
  if (r.data !== "ok") return answer(statusFor(String(r.data)), String(r.data));

  const ban = await admin.auth.admin.updateUserById(id, { ban_duration: status === "active" ? "none" : BAN_FOREVER });
  if (ban.error) return answer(502, "auth_sync_failed", { saved: ["database"] });
  // Verify Supabase Auth holds the matching ban.
  const auth = await admin.auth.admin.getUserById(id);
  const bannedUntil = (auth.data?.user as { banned_until?: string | null } | null)?.banned_until;
  const banned = !!bannedUntil && Date.parse(bannedUntil) > Date.now();
  if (auth.error || banned !== (status !== "active")) return answer(502, "auth_sync_failed", { saved: ["database"] });

  const after = await readUser(caller, id);
  if (after?.status !== status) return answer(500, "not_saved");
  return answer(200, "ok");
}
