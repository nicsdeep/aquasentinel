"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Sheet } from "@/components/ui/sheet";
import { ROLE_LABEL } from "@/lib/auth/session";
import { COUNTRIES, isEmail, toE164 } from "@/lib/auth/copy";
import { MEMBER_ROLES, type MemberRole } from "@/lib/admin/add-user";
import { callUsersApi, messageFor, USER_STATUS, userStatus, type InvitationOutcome, type UserRow } from "@/lib/admin/users";
import { formatAge, secondsSince } from "@/lib/format";
import { getSupabase } from "@/lib/supabase/client";

const field = "block min-h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm";

type Field = "name" | "phone" | "email";

/** Local part of a Kenyan E.164 number for the Tel field ("+254712345678" → "712345678"). */
const localPart = (e164: string | null) => (e164?.startsWith("+254") ? e164.slice(4) : (e164 ?? ""));

export type DrawerResult = { kind: "added"; name: string; invitation?: InvitationOutcome } | { kind: "saved"; name: string; unchanged: boolean };

/**
 * One compact drawer for adding and editing a user (owner's mockup, 16 Dec 2026). Mobile number required (the main
 * identifier for community users), email optional. Adding can send the invitation (SMS, and email when given) in the same step.
 * The full number is read only here, from `admin_get_user` (platform administrator); the list shows it masked.
 */
export function UserDrawer({
  open,
  onClose,
  siteId,
  editing,
  onDone,
  onReauth,
}: {
  open: boolean;
  onClose: () => void;
  siteId: string;
  /** The user being edited, or null to add a new one. */
  editing: UserRow | null;
  onDone: (result: DrawerResult) => void;
  onReauth: (retry: () => void) => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [hadEmail, setHadEmail] = useState(false);
  const [role, setRole] = useState<MemberRole>("technician");
  const [invite, setInvite] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Fill the form each time the drawer opens: empty to add, the current details (with the full number) to edit.
  useEffect(() => {
    if (!open) return;
    let live = true;
    const fill = async () => {
      setErrors({});
      setFailure(null);
      setInvite(true);
      if (!editing) {
        setName("");
        setPhone("");
        setEmail("");
        setHadEmail(false);
        setRole("technician");
        return;
      }
      setName(editing.full_name);
      setEmail(editing.email ?? "");
      setHadEmail(!!editing.email);
      setRole(editing.role ?? "technician");
      setPhone("");
      setLoading(true);
      const { data, error } = await getSupabase()!.rpc("admin_get_user", { p_user: editing.user_id });
      if (!live) return;
      setLoading(false);
      const row = (data as Array<{ phone_e164: string | null }> | null)?.[0];
      if (error || !row) return setFailure("The details could not be loaded. Close and try again.");
      setPhone(localPart(row.phone_e164));
    };
    void fill();
    return () => {
      live = false;
    };
  }, [open, editing]);

  function check() {
    const next: Partial<Record<Field, string>> = {};
    if (name.trim().length < 1 || name.trim().length > 120) next.name = messageFor("invalid_name");
    if (!toE164(phone, COUNTRIES[0])) next.phone = messageFor("invalid_phone");
    if (email.trim() && !isEmail(email)) next.email = messageFor("invalid_email");
    if (hadEmail && !email.trim()) next.email = messageFor("email_cannot_be_removed");
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function submit() {
    if (busy) return;
    setFailure(null);
    if (!check()) return;
    setBusy(true);
    const body = { site: siteId, name, phone, email, role, ...(editing ? {} : { invite }) };
    const res = editing
      ? await callUsersApi(`/api/admin/people/${editing.user_id}`, "PATCH", body)
      : await callUsersApi("/api/admin/people", "POST", body);
    setBusy(false);
    if (res.result === "ok" || res.result === "unchanged") {
      onDone(editing ? { kind: "saved", name: name.trim(), unchanged: res.result === "unchanged" } : { kind: "added", name: name.trim(), invitation: res.invitation });
      return;
    }
    if (res.result === "reauth_required") return onReauth(() => void submit());
    if (res.result.startsWith("invalid_") && res.result !== "invalid_role") {
      const key = res.result.replace("invalid_", "") as Field;
      return setErrors({ [key]: messageFor(res.result) });
    }
    const partial = res.saved.length ? ` Already saved: ${res.saved.join(", ")}.` : "";
    setFailure(messageFor(res.result) + partial);
  }

  const status = editing ? USER_STATUS[userStatus(editing)] : null;

  return (
    <Sheet open={open} onClose={onClose} title={editing ? "Edit user" : "Add user"}>
      <form
        noValidate
        className="space-y-5"
        aria-busy={loading || undefined}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {editing && status && (
          <dl className="grid grid-cols-2 gap-3 rounded-xl border border-line bg-surface p-3 text-sm">
            <div>
              <dt className="text-ink-subtle">Status</dt>
              <dd className="mt-1">
                <Badge tone={status.tone}>
                  <status.icon className="size-3.5" aria-hidden /> {status.label}
                </Badge>
              </dd>
            </div>
            <div>
              <dt className="text-ink-subtle">Last sign in</dt>
              <dd className="mt-1 font-medium text-ink">{editing.last_sign_in_at ? formatAge(secondsSince(editing.last_sign_in_at)) : "Never"}</dd>
            </div>
          </dl>
        )}

        <div>
          <label htmlFor="user-name" className="text-sm font-semibold text-ink">
            Full name <span className="text-crit" aria-hidden>*</span>
          </label>
          <input id="user-name" required autoComplete="off" className={`${field} mt-1.5`} value={name} onChange={(e) => setName(e.target.value)}
            aria-invalid={!!errors.name} aria-describedby={errors.name ? "user-name-error" : undefined} />
          {errors.name && <p id="user-name-error" className="mt-1.5 text-sm text-crit">{errors.name}</p>}
        </div>

        <div>
          <label htmlFor="user-phone" className="text-sm font-semibold text-ink">
            Phone number <span className="text-crit" aria-hidden>*</span>
          </label>
          <div className="mt-1.5 flex overflow-hidden rounded-xl border border-line bg-surface">
            <span className="grid shrink-0 place-items-center border-r border-line px-3 text-sm text-ink-muted">+254</span>
            <input id="user-phone" required type="tel" inputMode="tel" autoComplete="off" placeholder={COUNTRIES[0].placeholder}
              className="min-h-11 w-full bg-transparent px-3 text-sm" value={phone} disabled={loading} onChange={(e) => setPhone(e.target.value)}
              aria-invalid={!!errors.phone} aria-describedby={errors.phone ? "user-phone-error" : undefined} />
          </div>
          {errors.phone && <p id="user-phone-error" className="mt-1.5 text-sm text-crit">{errors.phone}</p>}
        </div>

        <div>
          <label htmlFor="user-email" className="text-sm font-semibold text-ink">
            Email <span className="font-normal text-ink-subtle">(optional)</span>
          </label>
          <input id="user-email" type="email" inputMode="email" autoComplete="off" className={`${field} mt-1.5`} value={email}
            onChange={(e) => setEmail(e.target.value)} aria-invalid={!!errors.email} aria-describedby={errors.email ? "user-email-error" : undefined} />
          {errors.email && <p id="user-email-error" className="mt-1.5 text-sm text-crit">{errors.email}</p>}
        </div>

        <div>
          <label htmlFor="user-role" className="text-sm font-semibold text-ink">
            Role <span className="text-crit" aria-hidden>*</span>
          </label>
          <select id="user-role" className={`${field} mt-1.5`} value={role} onChange={(e) => setRole(e.target.value as MemberRole)}>
            {MEMBER_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
        </div>

        {!editing && (
          <div className="flex items-start justify-between gap-4 rounded-xl border border-line bg-surface p-3">
            <div>
              <p id="invite-label" className="text-sm font-semibold text-ink">Send invitation now</p>
              <p id="invite-help" className="mt-0.5 text-xs text-ink-muted">An SMS with the sign-in link goes to their phone, and a sign-in email too if you gave one. You will see which went through.</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={invite}
              aria-labelledby="invite-label"
              aria-describedby="invite-help"
              onClick={() => setInvite((v) => !v)}
              className={`relative mt-0.5 h-7 w-12 shrink-0 rounded-full transition-colors ${invite ? "bg-accent" : "bg-line"}`}
            >
              <span className={`absolute top-1 size-5 rounded-full bg-white shadow transition-transform ${invite ? "translate-x-6" : "translate-x-1"}`} />
            </button>
          </div>
        )}

        {failure && <p role="alert" className="rounded-xl bg-crit-soft px-3 py-2 text-sm font-medium text-crit">{failure}</p>}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" variant="primary" loading={busy} disabled={loading}>{editing ? "Save changes" : "Add user"}</Button>
        </div>
      </form>
    </Sheet>
  );
}
