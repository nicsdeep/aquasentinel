import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseAddUser } from "@/lib/admin/add-user";

const SITE = "5a1e0000-0000-4000-8000-000000000001";
const callerRpc = vi.fn();
const getUser = vi.fn();
const createUser = vi.fn();
const deleteUser = vi.fn();

vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { getUser }, rpc: callerRpc }) }));
vi.mock("@/lib/supabase/server-admin", () => ({
  getServerAdminSupabase: () => ({ auth: { admin: { createUser, deleteUser } } }),
}));

describe("Add user input", () => {
  it("normalises a Kenyan number and keeps email optional", () => {
    expect(parseAddUser({ site: SITE, name: " Jane ", phone: "0700 000 555", email: "", role: "technician" })).toEqual({
      ok: true,
      value: { site: SITE, name: "Jane", phone: "+254700000555", email: null, role: "technician" },
    });
  });
  it("refuses a bad name, number, email or role", () => {
    expect(parseAddUser({ site: SITE, name: "", phone: "0700000555", role: "technician" })).toEqual({ ok: false, error: "invalid_name" });
    expect(parseAddUser({ site: SITE, name: "J", phone: "12", role: "technician" })).toEqual({ ok: false, error: "invalid_phone" });
    expect(parseAddUser({ site: SITE, name: "J", phone: "0700000555", email: "x@", role: "technician" })).toEqual({ ok: false, error: "invalid_email" });
    expect(parseAddUser({ site: SITE, name: "J", phone: "0700000555", role: "owner" })).toEqual({ ok: false, error: "invalid_role" });
  });
});

describe("POST /api/admin/people", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "pk");
    vi.stubEnv("SUPABASE_SECRET_KEY", "sk");
    getUser.mockResolvedValue({ data: { user: { id: "admin" } } });
  });
  async function call(body: object) {
    const { POST } = await import("@/app/api/admin/people/route");
    const { NextRequest } = await import("next/server");
    const res = await POST(new NextRequest("http://localhost/api/admin/people", { method: "POST", body: JSON.stringify(body) }));
    return { status: res.status, result: (await res.json()).result };
  }
  const body = { site: SITE, name: "Jane", phone: "0700000555", email: "", role: "technician" };

  it("refuses a signed-out caller", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    expect(await call(body)).toEqual({ status: 401, result: "signed_out" });
  });
  it("refuses a non-admin, or an admin without a recent code, before creating anything", async () => {
    callerRpc.mockResolvedValue({ data: "not_authorised", error: null });
    expect(await call(body)).toEqual({ status: 403, result: "not_authorised" });
    callerRpc.mockResolvedValue({ data: "reauth_required", error: null });
    expect(await call(body)).toEqual({ status: 403, result: "reauth_required" });
    expect(createUser).not.toHaveBeenCalled();
  });
  it("creates the account with the trusted number and adds the member", async () => {
    callerRpc.mockResolvedValue({ data: "ok", error: null });
    createUser.mockResolvedValue({ data: { user: { id: "new" } }, error: null });
    expect(await call(body)).toEqual({ status: 200, result: "ok" });
    expect(createUser).toHaveBeenCalledWith({
      phone: "254700000555",
      phone_confirm: true,
      user_metadata: { full_name: "Jane" },
      app_metadata: { phone_e164: "+254700000555" },
    });
    expect(callerRpc).toHaveBeenLastCalledWith("admin_add_member", { p_site: SITE, p_user: "new", p_role: "technician" });
  });
  it("reports a number already in use", async () => {
    callerRpc.mockResolvedValue({ data: "ok", error: null });
    createUser.mockResolvedValue({ data: { user: null }, error: { status: 422, message: "Phone number already registered" } });
    expect(await call(body)).toEqual({ status: 409, result: "already_registered" });
  });
  it("removes the new account if the membership cannot be added", async () => {
    callerRpc.mockResolvedValueOnce({ data: "ok", error: null }).mockResolvedValueOnce({ data: "not_found", error: null });
    createUser.mockResolvedValue({ data: { user: { id: "new" } }, error: null });
    expect(await call(body)).toEqual({ status: 500, result: "not_found" });
    expect(deleteUser).toHaveBeenCalledWith("new");
  });
});
