import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionsFor, addedMessage, countByStatus, invitationMessage, queryUsers, userStatus, type UserRow } from "@/lib/admin/users";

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
    expect(actionsFor(row({ role: null }), rows, "a").map((i) => i.action)).toEqual(["assign", "delete"]);
    expect(userStatus(row({ role: null }))).toBe("no_access");
  });
  it("never words a sandbox invitation as reaching a phone", () => {
    expect(invitationMessage({ sent: true, sandbox: true })).toMatch(/simulator/);
    expect(invitationMessage({ sent: false, reason: "sms_live_not_approved" })).toBe(
      "The invitation was not sent. SMS failed: live SMS is not approved yet.");
    expect(invitationMessage({ sent: false, reason: "sms_failed", provider: "UserInBlacklist" })).toBe(
      "The invitation was not sent. SMS failed: this number has blocked messages from our SMS sender.");
    expect(invitationMessage({ sent: false, reason: "sms_failed", provider: "SomethingNew" })).toMatch(/\(SomethingNew\)/);
    expect(invitationMessage({ sent: false, reason: "sms_failed", provider: "HTTP 403: <html> <head>" })).toBe(
      "The invitation was not sent. SMS failed: the SMS provider could not be reached (error 403).");
  });
  it("says where the invitation went: SMS, email or both", () => {
    expect(invitationMessage({ sent: true, email: "sent" })).toBe("Invitation sent by SMS and email. Delivery is not confirmed yet.");
    expect(invitationMessage({ sent: false, reason: "sms_failed", provider: "UserInBlacklist", email: "sent" })).toBe(
      "Invitation sent by email. SMS failed: this number has blocked messages from our SMS sender. Delivery is not confirmed yet.");
    expect(invitationMessage({ sent: true, email: "failed" })).toBe(
      "Invitation sent by SMS. Email failed: the email could not be sent. Delivery is not confirmed yet.");
    expect(invitationMessage({ sent: false, reason: "sms_failed", provider: "RiskHold", email: "failed" })).toBe(
      "The invitation was not sent. SMS failed: the provider held the message for a safety review; email failed: the email could not be sent.");
  });
  it("reports the account and the invitation separately after Add user", () => {
    expect(addedMessage("Charles", { sent: false, reason: "sms_failed", provider: "RiskHold" })).toBe(
      "Charles added successfully. The invitation was not sent. SMS failed: the provider held the message for a safety review. You can resend the invitation from Users.");
    expect(addedMessage("Charles", { sent: false, reason: "sms_failed", provider: "UserInBlacklist", email: "sent" })).toBe(
      "Charles added successfully. Invitation sent by email. SMS failed: this number has blocked messages from our SMS sender. Delivery is not confirmed yet.");
    expect(addedMessage("Charles")).toBe("Charles added successfully. They can sign in with their number.");
    expect(addedMessage("Charles", { sent: true })).toBe("Charles added successfully. Invitation sent by SMS. Delivery is not confirmed yet.");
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
    getUserById.mockResolvedValue({ data: { user: { banned_until: "2126-01-01T00:00:00Z" } }, error: null });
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
    getUserById.mockResolvedValue({ data: { user: { user_metadata: { full_name: "Jane" } } }, error: null });
    updateUserById.mockResolvedValue({ error: null });
    const { DELETE } = await import("@/app/api/admin/people/[id]/route");
    const res = await DELETE(await req("DELETE"), params);
    expect(await res.json()).toEqual({ result: "ok" });
    expect(deleteUser).toHaveBeenCalledWith(ID, true);
    expect(updateUserById).toHaveBeenCalledWith(ID, expect.objectContaining({ user_metadata: { full_name: "Deleted user" } }));
  });
  it("refuses deleting oneself before the sign-in account is touched", async () => {
    rpcs({ admin_delete_user: "cannot_change_self" });
    const { DELETE } = await import("@/app/api/admin/people/[id]/route");
    const res = await DELETE(await req("DELETE"), params);
    expect(res.status).toBe(409);
    expect(deleteUser).not.toHaveBeenCalled();
  });
  const SITE = "5a1e0000-0000-4000-8000-000000000001";
  const editBody = { site: SITE, name: "Nicholas Kioko", phone: "0700000555", email: "", role: "admin" };
  const before = { full_name: "Old", email: null, phone_e164: "+254700000555", locale: "en", account_status: "active", last_sign_in_at: null };
  const after = { ...before, full_name: "Nicholas Kioko" };

  it("mirrors a renamed user to the Supabase Auth display name and verifies both", async () => {
    let reads = 0;
    callerRpc.mockImplementation(async (fn: string) => {
      if (fn === "admin_get_user") return { data: [reads++ === 0 ? before : after], error: null };
      if (fn === "admin_list_users") return { data: [{ user_id: ID, role: "admin" }], error: null };
      return { data: "ok", error: null };
    });
    let authName = "";
    getUserById.mockImplementation(async () => ({ data: { user: { phone: "254700000555", user_metadata: { full_name: authName } } }, error: null }));
    updateUserById.mockImplementation(async (_id: string, u: { user_metadata?: { full_name: string } }) => {
      authName = u.user_metadata?.full_name ?? authName;
      return { error: null };
    });
    const { PATCH } = await import("@/app/api/admin/people/[id]/route");
    const res = await PATCH(await req("PATCH", editBody), params);
    expect(await res.json()).toMatchObject({ result: "ok" });
    expect(updateUserById).toHaveBeenCalledWith(ID, { user_metadata: { full_name: "Nicholas Kioko" } });
  });
  it("reports a profile saved but Auth refused, and a retry repairs it", async () => {
    let reads = 0;
    callerRpc.mockImplementation(async (fn: string) => {
      if (fn === "admin_get_user") return { data: [reads++ === 0 ? before : after], error: null };
      if (fn === "admin_list_users") return { data: [{ user_id: ID, role: "admin" }], error: null };
      return { data: "ok", error: null };
    });
    getUserById.mockResolvedValue({ data: { user: { phone: "254700000555", user_metadata: { full_name: "" } } }, error: null });
    updateUserById.mockResolvedValue({ error: { message: "down", status: 500 } });
    const { PATCH } = await import("@/app/api/admin/people/[id]/route");
    const res = await PATCH(await req("PATCH", editBody), params);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ result: "auth_sync_failed", saved: ["name"] });
    // Retry: the profile already has the new name, but Auth still differs, so the route writes Auth again.
    reads = 1;
    let authName = "";
    getUserById.mockImplementation(async () => ({ data: { user: { phone: "254700000555", user_metadata: { full_name: authName } } }, error: null }));
    updateUserById.mockImplementation(async (_id: string, u: { user_metadata?: { full_name: string } }) => {
      authName = u.user_metadata?.full_name ?? authName;
      return { error: null };
    });
    const again = await PATCH(await req("PATCH", editBody), params);
    expect(await again.json()).toMatchObject({ result: "ok" });
  });
  it("reconcile repairs name and ban drift through the Auth Admin API", async () => {
    let drift = [{ user_id: ID, kind: "name_mismatch" }, { user_id: ID, kind: "no_membership" }];
    callerRpc.mockImplementation(async (fn: string) => {
      if (fn === "admin_identity_drift") return { data: drift, error: null };
      if (fn === "admin_get_user") return { data: [after], error: null };
      return { data: "ok", error: null };
    });
    getUserById.mockResolvedValue({ data: { user: { user_metadata: {} } }, error: null });
    updateUserById.mockImplementation(async () => {
      drift = [{ user_id: ID, kind: "no_membership" }];
      return { error: null };
    });
    const { POST } = await import("@/app/api/admin/people/reconcile/route");
    const { NextRequest } = await import("next/server");
    const res = await POST(new NextRequest("http://localhost/api/admin/people/reconcile", { method: "POST" }));
    expect(await res.json()).toEqual({ result: "ok", repaired: 1, remaining: { no_membership: 1 } });
    expect(updateUserById).toHaveBeenCalledWith(ID, { user_metadata: { full_name: "Nicholas Kioko" } });
  });
  it("does not resend an invitation within a minute", async () => {
    rpcs({ admin_invitation_check: "too_soon" });
    const { POST } = await import("@/app/api/admin/people/[id]/invite/route");
    const res = await POST(await req("POST"), params);
    expect((await res.json()).result).toBe("too_soon");
  });
});
