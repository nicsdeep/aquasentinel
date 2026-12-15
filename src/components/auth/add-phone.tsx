"use client";

import { useState } from "react";
import { ChevronRight, CircleCheck, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/lib/auth/session";
import { COPY, COUNTRIES, errorKind, formatPhone, toE164 } from "@/lib/auth/copy";
import { getSupabase } from "@/lib/supabase/client";
import { CodeInput, emptyCode } from "./code-input";

/** "+254712345678" → "+254 7•• ••• 678" */
function masked(e164: string) {
  const f = formatPhone(e164);
  return f.length > 8 ? `${f.slice(0, 6)}•• ••• ${f.slice(-3)}` : f;
}

/**
 * Adds a mobile number to the signed-in account. Supabase Auth sends a code to the number; entering it proves the
 * person owns it and links it to this same account (no second identity). The database then copies the verified number
 * to the profile (migration auth_otp_hardening), so the person can also sign in by SMS.
 */
export function AddPhone() {
  const session = useSession();
  const { notify } = useToast();
  const t = COPY.en;
  const [phone, setPhone] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [digits, setDigits] = useState(emptyCode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (session.status !== "signed_in") return null;
  const current = session.user.phone ? `+${session.user.phone.replace(/^\+/, "")}` : null;

  async function send() {
    setError(null);
    const e164 = toE164(phone, COUNTRIES[0]);
    if (!e164) return setError(t.invalidPhone);
    setBusy(true);
    const { error: e } = await getSupabase()!.auth.updateUser({ phone: e164 });
    setBusy(false);
    if (e) return setError(e.message.toLowerCase().includes("already") ? "This number is already linked to another account." : t.errors[errorKind(e.message)]);
    setPending(e164);
    setDigits(emptyCode());
  }

  async function verify(code: string) {
    if (!pending || busy) return;
    setBusy(true);
    setError(null);
    const { error: e } = await getSupabase()!.auth.verifyOtp({ phone: pending, token: code, type: "phone_change" });
    setBusy(false);
    if (e) {
      setError(t.errors[errorKind(e.message)]);
      setDigits(emptyCode());
      return;
    }
    setPending(null);
    setPhone("");
    await session.refresh();
    notify("success", "Mobile number verified. You can now also sign in by SMS.");
  }

  return (
    <div className="space-y-3 rounded-xl border border-line p-4">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <Smartphone className="size-4 text-ink-subtle" aria-hidden /> Mobile number for sign-in
      </p>
      {current && !pending && (
        <p className="flex items-center gap-2 text-sm text-ink-muted">
          <CircleCheck className="size-4 text-ok" aria-hidden /> Verified: <span className="tabular-nums">{masked(current)}</span>
        </p>
      )}
      {pending ? (
        <div className="space-y-3">
          <p className="text-sm text-ink-muted">
            Enter the 6-digit code sent to <b className="font-semibold text-ink">{formatPhone(pending)}</b>.
          </p>
          <CodeInput digits={digits} onChange={setDigits} onComplete={verify} disabled={busy} label={t.codeLabel} digitLabel={t.digit} />
          <div className="flex flex-wrap gap-2">
            <Button variant="dark" loading={busy} disabled={digits.some((d) => !d)} onClick={() => verify(digits.join(""))}>
              Verify number
            </Button>
            <Button variant="ghost" onClick={() => setPending(null)}>Cancel</Button>
          </div>
        </div>
      ) : (
        <form
          className="flex flex-wrap items-end gap-2"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <label className="min-w-0 flex-1 text-sm font-medium">
            {current ? "Change number" : "Add your number"}
            <span className="mt-1 flex min-h-11 rounded-xl border border-line bg-surface">
              <span className="grid place-items-center border-r border-line px-3 text-sm tabular-nums text-ink-muted">+254</span>
              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel-national"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="7XX XXX XXX"
                className="min-w-0 flex-1 rounded-r-xl bg-transparent px-3 text-base tabular-nums"
              />
            </span>
          </label>
          <Button type="submit" variant="secondary" loading={busy}>
            Send code <ChevronRight className="size-4" aria-hidden />
          </Button>
        </form>
      )}
      {error && <p className="rounded-lg bg-crit-soft px-3 py-2 text-sm font-medium text-crit" role="alert">{error}</p>}
    </div>
  );
}
