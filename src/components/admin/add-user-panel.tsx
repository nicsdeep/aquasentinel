"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { ROLE_LABEL } from "@/lib/auth/session";
import { COUNTRIES, isEmail, toE164 } from "@/lib/auth/copy";
import { MEMBER_ROLES, type MemberRole } from "@/lib/admin/add-user";

const field = "block min-h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm";

const ERRORS: Record<string, string> = {
  invalid_name: "Enter a name (1 to 120 characters).",
  invalid_phone: "Enter a Kenyan mobile number, for example 0712 345 678.",
  invalid_email: "Enter a valid email address, or leave it empty.",
  already_registered: "This number or email is already on AquaSentinel. Find the person in the list and change their role there.",
  not_authorised: "Only the platform administrator can add people.",
  not_configured: "Adding people is not set up yet (the server key is missing).",
  signed_out: "Your session has ended. Sign in again.",
};

type Field = "name" | "phone" | "email";

/**
 * "Add user" side panel (owner's choice, 16 Dec 2026): name, mobile number (the main identifier, since many community
 * users have no email), optional email and role. The server creates the sign-in account; the database checks the
 * administrator and records who added whom. The list updates live through Realtime.
 */
export function AddUserPanel({
  open,
  onClose,
  siteId,
  siteName,
  onAdded,
  onReauth,
}: {
  open: boolean;
  onClose: () => void;
  siteId: string;
  siteName: string;
  onAdded: (name: string) => void;
  onReauth: (retry: () => void) => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<MemberRole>("technician");
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function reset() {
    setName("");
    setPhone("");
    setEmail("");
    setRole("technician");
    setErrors({});
    setFailure(null);
  }

  function check() {
    const next: Partial<Record<Field, string>> = {};
    if (name.trim().length < 1 || name.trim().length > 120) next.name = ERRORS.invalid_name;
    if (!toE164(phone, COUNTRIES[0])) next.phone = ERRORS.invalid_phone;
    if (email.trim() && !isEmail(email)) next.email = ERRORS.invalid_email;
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function submit() {
    setFailure(null);
    if (!check()) return;
    setBusy(true);
    const res = await fetch("/api/admin/people", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ site: siteId, name, phone, email, role }),
    }).catch(() => null);
    const result = String((await res?.json().catch(() => null))?.result ?? "failed");
    setBusy(false);
    if (result === "ok") {
      onAdded(name.trim());
      reset();
      return;
    }
    if (result === "reauth_required") return onReauth(() => void submit());
    if (result.startsWith("invalid_")) {
      const key = result.replace("invalid_", "") as Field;
      return setErrors({ [key]: ERRORS[result] });
    }
    setFailure(ERRORS[result] ?? "The person could not be added. Check your connection and try again.");
  }

  return (
    <Sheet open={open} onClose={onClose} title="Add user">
      <form
        noValidate
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <p className="text-sm text-ink-muted">They will sign in to {siteName} with a code sent to their mobile number.</p>

        <div>
          <label htmlFor="add-name" className="text-sm font-semibold text-ink">Name</label>
          <input id="add-name" autoComplete="off" className={`${field} mt-1.5`} value={name} onChange={(e) => setName(e.target.value)}
            aria-invalid={!!errors.name} aria-describedby={errors.name ? "add-name-error" : undefined} />
          {errors.name && <p id="add-name-error" className="mt-1.5 text-sm text-crit">{errors.name}</p>}
        </div>

        <div>
          <label htmlFor="add-email" className="text-sm font-semibold text-ink">
            Email <span className="font-normal text-ink-subtle">(optional)</span>
          </label>
          <input id="add-email" type="email" inputMode="email" autoComplete="off" className={`${field} mt-1.5`} value={email}
            onChange={(e) => setEmail(e.target.value)} aria-invalid={!!errors.email} aria-describedby={errors.email ? "add-email-error" : undefined} />
          {errors.email && <p id="add-email-error" className="mt-1.5 text-sm text-crit">{errors.email}</p>}
        </div>

        <div>
          <label htmlFor="add-phone" className="text-sm font-semibold text-ink">Tel</label>
          <div className="mt-1.5 flex overflow-hidden rounded-xl border border-line bg-surface">
            <span className="grid shrink-0 place-items-center border-r border-line px-3 text-sm text-ink-muted">+254</span>
            <input id="add-phone" type="tel" inputMode="tel" autoComplete="off" placeholder={COUNTRIES[0].placeholder}
              className="min-h-11 w-full bg-transparent px-3 text-sm" value={phone} onChange={(e) => setPhone(e.target.value)}
              aria-invalid={!!errors.phone} aria-describedby={errors.phone ? "add-phone-error" : undefined} />
          </div>
          {errors.phone && <p id="add-phone-error" className="mt-1.5 text-sm text-crit">{errors.phone}</p>}
        </div>

        <div>
          <label htmlFor="add-role" className="text-sm font-semibold text-ink">Role</label>
          <select id="add-role" className={`${field} mt-1.5`} value={role} onChange={(e) => setRole(e.target.value as MemberRole)}>
            {MEMBER_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
        </div>

        {failure && <p role="alert" className="text-sm font-medium text-crit">{failure}</p>}

        <Button type="submit" variant="primary" loading={busy} className="w-full">Add user</Button>
      </form>
    </Sheet>
  );
}
