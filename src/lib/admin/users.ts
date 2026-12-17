import { CircleCheck, CircleDashed, CircleMinus, Clock, Lock, Trash2, type LucideIcon } from "lucide-react";
import type { Role } from "@/lib/auth/session";
import type { Tone } from "@/lib/status";

/** One row of `admin_list_users` (platform administrator only). */
export interface UserRow {
  user_id: string;
  full_name: string;
  email: string | null;
  phone_masked: string | null;
  has_phone: boolean;
  /** Null for a Supabase Auth account that is on no site yet. */
  role: Role | null;
  account_status: "active" | "suspended" | "inactive" | "deleted";
  last_sign_in_at: string | null;
  created_at: string;
  is_platform_admin: boolean;
  /** The water system of a farmer's or household's own account (customers.profile_id); they hold no site role. */
  customer_site?: string | null;
}

/** What the screen shows. "Pending invitation" is derived: an active account that has never signed in. */
export type UserStatus = "active" | "pending" | "suspended" | "inactive" | "deleted" | "no_access";

export const USER_STATUS: Record<UserStatus, { label: string; icon: LucideIcon; tone: Tone }> = {
  active: { label: "Active", icon: CircleCheck, tone: "ok" },
  pending: { label: "Pending invitation", icon: Clock, tone: "info" },
  suspended: { label: "Suspended", icon: Lock, tone: "warn" },
  inactive: { label: "Inactive", icon: CircleMinus, tone: "off" },
  deleted: { label: "Deleted", icon: Trash2, tone: "off" },
  no_access: { label: "No site access", icon: CircleDashed, tone: "warn" },
};

export function userStatus(u: Pick<UserRow, "account_status" | "last_sign_in_at" | "role" | "customer_site">): UserStatus {
  if (u.account_status === "deleted") return "deleted";
  if (u.role === null && !u.customer_site) return "no_access";
  if (u.account_status === "active") return u.last_sign_in_at ? "active" : "pending";
  return u.account_status;
}

/** The role column: a site role, a customer account, or none yet. */
export function roleText(u: Pick<UserRow, "role" | "customer_site">, label: Record<Role, string>) {
  return u.role ? label[u.role] : u.customer_site ? "Customer" : "No site";
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

export type StatusFilter = "all" | UserStatus;
export type SortKey = "name" | "last_sign_in";

export interface UserQuery {
  search: string;
  role: Role | "all";
  status: StatusFilter;
  sort: SortKey;
  descending: boolean;
  page: number;
}

export const PAGE_SIZE = 10;

/** Counts per status. "All" leaves out deleted accounts, which have their own filter. */
export function countByStatus(rows: UserRow[]) {
  const counts: Record<StatusFilter, number> = { all: 0, active: 0, pending: 0, suspended: 0, inactive: 0, deleted: 0, no_access: 0 };
  for (const r of rows) {
    const s = userStatus(r);
    counts[s] += 1;
    if (s !== "deleted") counts.all += 1;
  }
  return counts;
}

const digits = (s: string) => s.replace(/\D/g, "");

/** Search (name, email, the visible end of the number), role and status filters, sort, then one page. */
export function queryUsers(rows: UserRow[], q: UserQuery) {
  const term = q.search.trim().toLowerCase();
  const filtered = rows.filter((r) => {
    const s = userStatus(r);
    if (q.status === "all" ? s === "deleted" : s !== q.status) return false;
    if (q.role !== "all" && r.role !== q.role) return false;
    if (!term) return true;
    return (
      r.full_name.toLowerCase().includes(term) ||
      (r.email ?? "").toLowerCase().includes(term) ||
      (digits(term).length >= 2 && digits(r.phone_masked ?? "").includes(digits(term)))
    );
  });
  const sorted = [...filtered].sort((a, b) => {
    const order =
      q.sort === "name"
        ? a.full_name.localeCompare(b.full_name)
        : (a.last_sign_in_at ? Date.parse(a.last_sign_in_at) : 0) - (b.last_sign_in_at ? Date.parse(b.last_sign_in_at) : 0);
    return q.descending ? -order : order;
  });
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, q.page), pages);
  const start = (page - 1) * PAGE_SIZE;
  return { total: sorted.length, page, pages, from: sorted.length ? start + 1 : 0, to: Math.min(start + PAGE_SIZE, sorted.length), rows: sorted.slice(start, start + PAGE_SIZE) };
}

export type UserAction = "edit" | "invite" | "suspend" | "inactive" | "reactivate" | "delete" | "assign";

/**
 * Which menu items apply, and why an item is unavailable. The database enforces the same rules (self-change and
 * last-administrator guards); this only explains them before the administrator tries.
 */
export function actionsFor(row: UserRow, rows: UserRow[], myId: string | null) {
  const s = userStatus(row);
  if (s === "deleted") return [];
  // An account on no site: give it a role here, or delete it. Nothing is removed automatically.
  if (s === "no_access") return [{ action: "assign" as UserAction }, { action: "delete" as UserAction, disabled: row.user_id === myId ? "You can't change your own account." : undefined }];
  const self = row.user_id === myId;
  const activeAdmins = rows.filter((r) => r.account_status === "active" && r.role === "admin");
  const activePlatformAdmins = rows.filter((r) => r.account_status === "active" && r.is_platform_admin);
  const lastAdmin =
    row.account_status === "active" &&
    ((row.role === "admin" && activeAdmins.length <= 1) || (row.is_platform_admin && activePlatformAdmins.length <= 1));
  const blocked = self ? "You can't change your own account." : lastAdmin ? "The last active administrator can't be removed." : null;
  const items: Array<{ action: UserAction; disabled?: string }> = [{ action: "edit" }];
  if (s === "pending") items.push({ action: "invite", disabled: row.has_phone ? undefined : "No mobile number." });
  if (s === "active" || s === "pending") items.push({ action: "suspend", disabled: blocked ?? undefined });
  if (s !== "inactive") {
    if (s === "suspended") items.push({ action: "reactivate" });
    items.push({ action: "inactive", disabled: blocked ?? undefined });
  } else {
    items.push({ action: "reactivate" });
  }
  items.push({ action: "delete", disabled: blocked ?? undefined });
  return items;
}

/** Words for every code the server or database can answer with. Nothing is reported as done unless it is. */
export const RESULT_MESSAGES: Record<string, string> = {
  not_authorised: "Only the platform administrator can manage users.",
  signed_out: "Your session has ended. Sign in again.",
  not_configured: "User management is not set up yet (the server key is missing).",
  invalid_name: "Enter a name (1 to 120 characters).",
  invalid_phone: "Enter a Kenyan mobile number, for example 0712 345 678.",
  invalid_email: "Enter a valid email address, or leave it empty.",
  invalid_role: "Choose a role.",
  invalid_status: "That status is not allowed.",
  already_registered: "This number or email already belongs to another account.",
  email_cannot_be_removed: "An email address can be changed but not removed.",
  not_found: "This user could not be found.",
  not_a_member: "This user is no longer on this site.",
  cannot_change_self: "You can't change your own account.",
  last_admin: "The last active administrator can't be removed or changed.",
  deleted: "This account was deleted and can't be changed.",
  not_active: "Only active accounts can be invited.",
  no_phone: "This user has no mobile number.",
  already_signed_in: "This user has already signed in, so no invitation is needed.",
  too_soon: "An invitation was sent less than a minute ago. Wait a minute and try again.",
  sms_not_configured: "The invitation was not sent: SMS is not set up yet.",
  sms_live_not_approved: "The invitation was not sent: live SMS is not approved yet.",
  sms_failed: "The invitation was not sent: the SMS provider refused it. Try again later.",
  auth_sync_failed: "Saved in AquaSentinel, but the sign-in account was not updated. Try again to finish.",
  not_saved: "The change could not be confirmed. The list shows the current state.",
  already_member: "This user is already on this site.",
  failed: "Something went wrong. Check your connection and try again.",
};

export function messageFor(code: string) {
  return RESULT_MESSAGES[code] ?? RESULT_MESSAGES.failed;
}

export interface InvitationOutcome {
  /** The SMS: accepted by Africa's Talking (never "received by the phone"). */
  sent: boolean;
  sandbox?: boolean;
  reason?: string;
  /** Africa's Talking's own word for a refusal, e.g. "UserInBlacklist". */
  provider?: string;
  /** The email (Supabase Auth's sign-in email): accepted for sending, refused, or absent when the account has no email. */
  email?: "sent" | "failed";
}

/** Africa's Talking refusal statuses in plain words (their documented recipient statuses). */
const PROVIDER_REASONS: Record<string, string> = {
  UserInBlacklist: "this number has blocked messages from our SMS sender",
  InvalidPhoneNumber: "the provider says the number is not valid",
  InsufficientBalance: "the SMS account has no credit",
  InvalidSenderId: "the SMS sender name is not approved",
  RiskHold: "the provider held the message for a safety review",
  UserInactive: "the SMS account is not active",
  CouldNotRoute: "the provider could not reach this mobile network",
  RejectedByGateway: "the mobile network refused the message",
  DoNotDisturbRejection: "this number does not accept promotional messages",
  Unreachable: "the SMS provider could not be reached",
};

function providerWords(provider?: string) {
  if (!provider) return "the SMS provider refused it";
  // A transport error ("HTTP 403: <html>…") is not the provider's verdict on the message: say so plainly.
  const http = /^HTTP (\d{3})/.exec(provider);
  if (http) return `the SMS provider could not be reached (error ${http[1]})`;
  return PROVIDER_REASONS[provider] ?? `the SMS provider refused it (${provider})`;
}

/** Why the SMS did not go, in plain words without a trailing full stop. */
function smsWhy(inv: InvitationOutcome) {
  const why = inv.reason && inv.reason !== "sms_failed" ? messageFor(inv.reason).replace(/^The invitation was not sent: /, "") : providerWords(inv.provider);
  return why.replace(/\.$/, "");
}

/** True when the invitation went out on at least one channel. */
export const invitationWent = (inv: InvitationOutcome) => inv.sent || inv.email === "sent";

/**
 * Where the invitation went, honestly: "sent" means the SMS provider or the email sender accepted it, never that the
 * person received it. Each channel is reported on its own (SMS and, when the account has one, email).
 */
export function invitationMessage(inv: InvitationOutcome) {
  const went = [inv.sent && "SMS", inv.email === "sent" && "email"].filter(Boolean) as string[];
  const failed: string[] = [];
  if (!inv.sent) failed.push(`SMS failed: ${smsWhy(inv)}`);
  if (inv.email === "failed") failed.push("email failed: the email could not be sent");
  if (!went.length) return `The invitation was not sent. ${capital(failed.join("; "))}.`;
  const sandbox = inv.sent && inv.sandbox ? " The SMS went to the Africa's Talking test simulator (sandbox), not to a real phone." : "";
  const tail = failed.length ? ` ${capital(failed.join("; "))}.` : "";
  return `Invitation sent by ${went.join(" and ")}.${tail}${sandbox} Delivery is not confirmed yet.`;
}

const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** One message after "Add user": the account and the invitation are reported separately and honestly. */
export function addedMessage(name: string, inv?: InvitationOutcome) {
  const added = `${name} added successfully.`;
  if (!inv) return `${added} They can sign in with their number.`;
  return `${added} ${invitationMessage(inv)}${invitationWent(inv) ? "" : " You can resend the invitation from Users."}`;
}

/** Calls a user-management route and returns its result code (never throws). */
export async function callUsersApi(path: string, method: "POST" | "PATCH" | "DELETE", body?: unknown) {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => null);
  const data = ((await res?.json().catch(() => null)) ?? {}) as { result?: string; invitation?: InvitationOutcome; saved?: string[] };
  return { result: String(data.result ?? "failed"), invitation: data.invitation, saved: data.saved ?? [] };
}
