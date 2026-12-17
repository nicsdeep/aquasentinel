import { COUNTRIES, isEmail, toE164 } from "@/lib/auth/copy";

export const MEMBER_ROLES = ["operator", "technician", "committee", "admin", "farmer"] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export interface AddUserInput {
  site: string;
  name: string;
  phone: string;
  email: string | null;
  role: MemberRole;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Checks and normalises an "Add user" or "Edit user" request (server side; the panel checks the same fields first). */
export function parseAddUser(body: unknown): { ok: true; value: AddUserInput } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (name.length < 1 || name.length > 120) return { ok: false, error: "invalid_name" };
  const phone = typeof b.phone === "string" ? toE164(b.phone, COUNTRIES[0]) : null;
  if (!phone) return { ok: false, error: "invalid_phone" };
  const rawEmail = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
  if (rawEmail && !isEmail(rawEmail)) return { ok: false, error: "invalid_email" };
  const role = b.role as MemberRole;
  if (!MEMBER_ROLES.includes(role)) return { ok: false, error: "invalid_role" };
  const site = typeof b.site === "string" && UUID.test(b.site) ? b.site : null;
  if (!site) return { ok: false, error: "not_found" };
  return { ok: true, value: { site, name, phone, email: rawEmail || null, role } };
}

