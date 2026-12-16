import type { NextRequest } from "next/server";
import { answer, openCaller, readUser, syncAuthMirror } from "@/lib/admin/admin-route";

type Drift = { user_id: string; kind: string };

/**
 * POST /api/admin/people/reconcile — repairs the Supabase Auth mirrors from AquaSentinel's source of truth:
 * the display name (from profiles.full_name) and the ban (from profiles.account_status), through the Auth Admin API.
 * The database lists the drift (admin_identity_drift: platform administrator only, empty for anyone else). Accounts on
 * no site and phone differences are reported, never changed automatically. The drift is read again and returned.
 */
export async function POST(request: NextRequest) {
  const ctx = await openCaller(request);
  if (ctx instanceof Response) return ctx;
  const { caller, admin } = ctx;

  const drift = await caller.rpc("admin_identity_drift");
  if (drift.error) return answer(500, "failed");
  const rows = (drift.data ?? []) as Drift[];
  let repaired = 0;
  let failed = 0;
  for (const userId of new Set(rows.filter((r) => r.kind === "name_mismatch" || r.kind === "ban_mismatch").map((r) => r.user_id))) {
    const user = await readUser(caller, userId);
    if (!user) continue;
    const ok = await syncAuthMirror(admin, userId, { fullName: user.fullName, blocked: user.status !== "active" });
    if (ok) repaired += 1;
    else failed += 1;
  }

  const again = await caller.rpc("admin_identity_drift");
  if (again.error) return answer(500, "failed");
  const remaining: Record<string, number> = {};
  for (const r of (again.data ?? []) as Drift[]) remaining[r.kind] = (remaining[r.kind] ?? 0) + 1;
  return answer(failed ? 502 : 200, failed ? "auth_sync_failed" : "ok", { repaired, remaining });
}
