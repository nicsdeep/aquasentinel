import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionsFor, countByStatus, invitationMessage, queryUsers, userStatus, type UserRow } from "@/lib/admin/users";

const ID = "00000000-0000-4000-8000-0000000000aa";
const callerRpc = vi.fn();
const getUser = vi.fn();
const updateUserById = vi.fn();
const deleteUser = vi.fn();
const getUserById = vi.fn();

vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { getUser }, rpc: callerRpc }) }));
vi.mock("@/lib/supabase/server-admin", () => ({
  getServerAdminSupabase: () => ({ auth: { admin: { updateUserById, deleteUser, getUserById } } }),
}));

const row = (over: Partial<UserRow>): UserRow => ({
  user_id: "u",
  full_name: "Jane Doe",
  email: null,
  phone_masked: "+254 ••• ••555",
  has_phone: true,
  role: "technician",
  account_status: "active",
  last_sign_in_at: "2026-12-01T00:00:00Z",
  created_at: "2026-11-01T00:00:00Z",
  is_platform_admin: false,
  ...over,
});

describe("User list logic", () => {
  const rows = [
    row({ user_id: "a", full_name: "Admin", role: "admin", is_platform_admin: true }),
    row({ user_id: "b", full_name: "Beth", last_sign_in_at: null }),
    row({ user_id: "c", full_name: "Carl", account_status: "suspended", email: "carl@example.com" }),
    row({ user_id: "d", full_name: "Dan", account_status: "deleted" }),
  ];
  it("derives Pending invitation from an active account that never signed in", () => {
    expect(userStatus(rows[1])).toBe("pending");
    expect(userStatus(rows[0])).toBe("active");
  });
  it("counts statuses; All leaves out deleted accounts", () => {
    expect(countByStatus(rows)).toMatchObject({ all: 3, active: 1, pending: 1, suspended: 1, deleted: 1 });
  });
  it("searches name, email and number, filters and pages", () => {
    const base = { search: "", role: "all" as const, status: "all" as const, sort: "name" as const, descending: false, page: 1 };
    expect(queryUsers(rows, base).rows.map((r) => r.user_id)).toEqual(["a", "b", "c"]);
    expect(queryUsers(rows, { ...base, search: "carl@" }).rows.map((r) => r.user_id)).toEqual(["c"]);
    expect(queryUsers(rows, { ...base, search: "555" }).total).toBe(3);
    expect(queryUsers(rows, { ...base, status: "deleted" }).rows.map((r) => r.user_id)).toEqual(["d"]);
    expect(queryUsers(rows, { ...base, role: "admin" }).total).toBe(1);
  });
  it("explains why self and last-administrator changes are unavailable", () => {
    const own = actionsFor(rows[0], rows, "a");
    expect(own.find((i) => i.action === "delete")?.disabled).toBe("You can't change your own account.");
    const last = actionsFor(rows[0], rows, "z");
    expect(last.find((i) => i.action === "suspend")?.disabled).toMatch(/last active administrator/);
    expect(actionsFor(rows[1], rows, "a").map((i) => i.action)).toEqual(["edit", "invite", "suspend", "inactive", "delete"]);
    expect(actionsFor(rows[2], rows, "a").map((i) => i.action)).toEqual(["edit", "reactivate", "inactive", "delete"]);
    expect(actionsFor(rows[3], rows, "a")).toEqual([]);
  });
  it("never words a sandbox invitation as reaching a phone", () => {
    expect(invitationMessage({ sent: true, sandbox: true })).toMatch(/simulator/);
    expect(invitationMessage({ sent: false, reason: "sms_live_not_approved" })).toMatch(/not sent/);
  });
});

describe("User management routes", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "pk");
    vi.stubEnv("SUPABASE_SECRET_KEY", "sk");
    getUser.mockResolvedValue({ data: { user: { id: "admin" } } });
  });
  const params = { params: Promise.resolve({ id: ID }) };
  const req = async (method: string, body?: object) => {
    const { NextRequest } = await import("next/server");
    return new NextRequest(`http://localhost/api/admin/people/${ID}`, { method, body: body ? JSON.stringify(body) : undefined });
  };
  const rpcs = (answers: Record<string, unknown>) =>
    callerRpc.mockImplementation(async (fn: string) => ({ data: answers[fn] ?? "ok", error: null }));

  it("refuses a non-admin before touching the sign-in account", async () => {
    rpcs({ admin_can_add_people: "not_authorised" });
    const { POST } = await import("@/app/api/admin/people/[id]/status/route");
    const res = await POST(await req("POST", { status: "suspended" }), params);
    expect(res.status).toBe(403);
    expect(updateUserById).not.toHaveBeenCalled();
  });
  it("suspends: database first, then the sign-in ban, then reads the final state back", async () => {
    rpcs({ admin_get_user: [{ account_status: "suspended" }] });
    updateUserById.mockResolvedValue({ error: null });
    const { POST } = await import("@/app/api/admin/people/[id]/status/route");
    const res = await POST(await req("POST", { status: "suspended" }), params);
    expect(await res.json()).toEqual({ result: "ok" });
    expect(updateUserById).toHaveBeenCalledWith(ID, { ban_duration: "876000h" });
  });
  it("does not ban when the database refuses (last administrator)", async () => {
    rpcs({ admin_set_account_status: "last_admin" });
    const { POST } = await import("@/app/api/admin/people/[id]/status/route");
    const res = await POST(await req("POST", { status: "inactive" }), params);
    expect(res.status).toBe(409);
    expect(updateUserById).not.toHaveBeenCalled();
  });
  it("reports a half-finished sync honestly instead of success", async () => {
    rpcs({});
    updateUserById.mockResolvedValue({ error: { message: "down", status: 500 } });
    const { POST } = await import("@/app/api/admin/people/[id]/status/route");
    const res = await POST(await req("POST", { status: "suspended" }), params);
    expect(res.status).toBe(502);
    expect((await res.json()).result).toBe("auth_sync_failed");
  });
  it("deletes softly and confirms the deleted state", async () => {
    rpcs({ admin_get_user: [{ account_status: "deleted" }] });
    deleteUser.mockResolvedValue({ error: null });
    const { DELETE } = await import("@/app/api/admin/people/[id]/route");
    const res = await DELETE(await req("DELETE"), params);
    expect(await res.json()).toEqual({ result: "ok" });
    expect(deleteUser).toHaveBeenCalledWith(ID, true);
  });
  it("refuses deleting oneself before the sign-in account is touched", async () => {
    rpcs({ admin_delete_user: "cannot_change_self" });
    const { DELETE } = await import("@/app/api/admin/people/[id]/route");
    const res = await DELETE(await req("DELETE"), params);
    expect(res.status).toBe(409);
    expect(deleteUser).not.toHaveBeenCalled();
  });
  it("does not resend an invitation within a minute", async () => {
    rpcs({ admin_invitation_check: "too_soon" });
    const { POST } = await import("@/app/api/admin/people/[id]/invite/route");
    const res = await POST(await req("POST"), params);
    expect((await res.json()).result).toBe("too_soon");
  });
});
