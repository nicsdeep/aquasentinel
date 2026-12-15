"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useSession } from "@/lib/auth/session";
import { COPY, errorKind, formatPhone } from "@/lib/auth/copy";
import { getSupabase } from "@/lib/supabase/client";
import { CodeInput, emptyCode } from "./code-input";

/**
 * Administrator changes need a code sign-in within the last 15 minutes (database rule, migration auth_otp_hardening).
 * When the database answers "reauth_required", this asks for a fresh code to the administrator's own email (or phone,
 * if the account has no email), which renews the session, and then retries the change.
 */
export function ConfirmIdentity({ open, onClose, onConfirmed }: { open: boolean; onClose: () => void; onConfirmed: () => void }) {
  const session = useSession();
  const t = COPY.en;
  const [sent, setSent] = useState(false);
  const [digits, setDigits] = useState(emptyCode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (session.status !== "signed_in") return null;
  const email = session.user.email || null;
  const phone = session.user.phone ? `+${session.user.phone.replace(/^\+/, "")}` : null;
  const target = email ?? (phone ? formatPhone(phone) : null);

  function close() {
    setSent(false);
    setError(null);
    setDigits(emptyCode());
    onClose();
  }

  async function send() {
    setBusy(true);
    setError(null);
    const db = getSupabase()!;
    const { error: e } = email
      ? await db.auth.signInWithOtp({ email, options: { shouldCreateUser: false } })
      : await db.auth.signInWithOtp({ phone: phone!, options: { shouldCreateUser: false } });
    setBusy(false);
    if (e) return setError(t.errors[errorKind(e.message)]);
    setSent(true);
    setDigits(emptyCode());
  }

  async function verify(code: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const db = getSupabase()!;
    const { error: e } = email
      ? await db.auth.verifyOtp({ email, token: code, type: "email" })
      : await db.auth.verifyOtp({ phone: phone!, token: code, type: "sms" });
    setBusy(false);
    if (e) {
      setError(t.errors[errorKind(e.message)]);
      setDigits(emptyCode());
      return;
    }
    close();
    onConfirmed();
  }

  return (
    <Dialog open={open} onClose={close} title="Confirm it's you" description="Changes to people's access need a sign-in code from the last 15 minutes.">
      {!sent ? (
        <div className="space-y-4">
          <p className="text-sm text-ink-muted">
            We&rsquo;ll send a 6-digit code to <b className="font-semibold text-ink">{target}</b>.
          </p>
          {error && <p className="rounded-lg bg-crit-soft px-3 py-2 text-sm font-medium text-crit" role="alert">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={close}>Cancel</Button>
            <Button variant="dark" loading={busy} disabled={!target} onClick={send}>
              Send code <ChevronRight className="size-4" aria-hidden />
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-ink-muted">{t.sentTo} <b className="font-semibold text-ink">{target}</b>.</p>
          <CodeInput digits={digits} onChange={setDigits} onComplete={verify} disabled={busy} label={t.codeLabel} digitLabel={t.digit} />
          {error && <p className="rounded-lg bg-crit-soft px-3 py-2 text-sm font-medium text-crit" role="alert">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={close}>Cancel</Button>
            <Button variant="dark" loading={busy} disabled={digits.some((d) => !d)} onClick={() => verify(digits.join(""))}>
              Confirm <ChevronRight className="size-4" aria-hidden />
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
