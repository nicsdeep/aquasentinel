"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Clock, Mail, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getSupabase } from "@/lib/supabase/client";
import {
  CODE_EXPIRY_SECONDS,
  COPY,
  COUNTRIES,
  RESEND_SECONDS,
  errorKind,
  formatPhone,
  isEmail,
  isUnknownAccountError,
  mmss,
  toE164,
  type Lang,
} from "@/lib/auth/copy";
import { cn } from "@/lib/cn";
import { CodeInput, emptyCode } from "./code-input";

/** Wrong codes allowed for one sent code before a new one is required (Supabase also rate-limits verification). */
const MAX_TRIES = 5;

/** Kenya's flag, simplified, for the default country code. Decorative: the code "+254" carries the meaning. */
function KenyaFlag() {
  return (
    <svg viewBox="0 0 30 20" className="h-5 w-[30px] shrink-0 rounded-[3px] ring-1 ring-line" aria-hidden>
      <rect width="30" height="6" fill="#000" />
      <rect y="6" width="30" height="1.2" fill="#fff" />
      <rect y="7.2" width="30" height="5.6" fill="#be0027" />
      <rect y="12.8" width="30" height="1.2" fill="#fff" />
      <rect y="14" width="30" height="6" fill="#007a3d" />
      <ellipse cx="15" cy="10" rx="3.6" ry="7.4" fill="#000" />
      <ellipse cx="15" cy="10" rx="2.2" ry="7.4" fill="#be0027" />
    </svg>
  );
}

/**
 * Passwordless sign-in by phone (SMS) or email: a 6-digit one-time code from Supabase Auth. Invite-only: codes go only
 * to people an administrator has added (shouldCreateUser: false), and the screen looks the same for unregistered
 * addresses, so nobody can use it to find out who has an account.
 */
export function OtpSignIn({ lang, onSignedIn }: { lang: Lang; onSignedIn: () => void }) {
  const t = COPY[lang];
  const supabase = getSupabase();
  const [method, setMethod] = useState<"phone" | "email">("phone");
  const [countryCode, setCountryCode] = useState("KE");
  const country = COUNTRIES.find((c) => c.code === countryCode) ?? COUNTRIES[0];
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [step, setStep] = useState<"address" | "code">("address");
  const [destination, setDestination] = useState("");
  const [digits, setDigits] = useState(emptyCode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [resendAt, setResendAt] = useState(0);
  const [expiresAt, setExpiresAt] = useState(0);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (step !== "code") return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [step]);

  const resendWait = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const remaining = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const expired = step === "code" && (remaining === 0 || tries >= MAX_TRIES);

  async function send(target: string, kind: "phone" | "email") {
    if (!supabase) return false;
    const { error: e } = await supabase.auth.signInWithOtp(
      kind === "phone"
        ? { phone: target, options: { shouldCreateUser: false } }
        : { email: target, options: { shouldCreateUser: false } },
    );
    if (e && !isUnknownAccountError(e.message)) {
      setError(t.errors[errorKind(e.message)]);
      return false;
    }
    const at = Date.now();
    setNow(at);
    setResendAt(at + RESEND_SECONDS * 1000);
    setExpiresAt(at + CODE_EXPIRY_SECONDS * 1000);
    setTries(0);
    setDigits(emptyCode());
    return true;
  }

  async function submitAddress() {
    setError(null);
    setNotice(null);
    const target = method === "phone" ? toE164(phone, country) : email.trim().toLowerCase();
    if (!target || (method === "email" && !isEmail(target))) {
      setError(method === "phone" ? t.invalidPhone : t.invalidEmail);
      return;
    }
    setBusy(true);
    const ok = await send(target, method);
    setBusy(false);
    if (!ok) return;
    setDestination(target);
    setStep("code");
  }

  async function resend() {
    setError(null);
    setBusy(true);
    const ok = await send(destination, method);
    setBusy(false);
    if (ok) setNotice(t.resent);
  }

  async function verify(code: string) {
    if (!supabase || busy || expired) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    // Never leave the button spinning: a check that has not answered in 15 seconds is reported, and can be retried.
    const { error: e } = await Promise.race([
      supabase.auth.verifyOtp(
        method === "phone" ? { phone: destination, token: code, type: "sms" } : { email: destination, token: code, type: "email" },
      ),
      new Promise<{ error: Error }>((done) => setTimeout(() => done({ error: new Error("timeout") }), 15000)),
    ]);
    if (e) {
      setBusy(false);
      setTries((n) => n + 1);
      setError(t.errors[errorKind(e.message)]);
      setDigits(emptyCode());
      return;
    }
    onSignedIn();
  }

  function back() {
    setStep("address");
    setError(null);
    setNotice(null);
  }

  const errorBox = error && (
    <p id="signin-error" className="rounded-xl bg-crit-soft px-3 py-2 text-sm font-medium text-crit" role="alert">
      {error}
    </p>
  );

  if (step === "code") {
    return (
      <div>
        <button
          type="button"
          onClick={back}
          className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-xl px-2 text-sm font-medium text-lp-blue hover:bg-lp-pill"
          aria-label={t.change}
        >
          <ChevronLeft className="size-5" aria-hidden />
          <span className="sr-only sm:not-sr-only">{t.change}</span>
        </button>
        <h1 className="mt-3 text-center font-sans lg:text-left text-[28px] font-bold leading-tight tracking-tight text-lp-ink md:text-[32px]">
          {method === "phone" ? t.verifyPhone : t.verifyEmail}
        </h1>
        <p className="mt-2 text-center text-[15px] text-lp-body lg:text-left">
          {t.sentTo} <b className="font-semibold text-lp-ink">{method === "phone" ? formatPhone(destination) : destination}</b>.
        </p>
        <p className="mt-1 text-center text-sm text-lp-body lg:text-left">{t.ifRegistered}</p>

        <div className="mt-6">
          <CodeInput digits={digits} onChange={setDigits} onComplete={verify} disabled={busy || expired} label={t.codeLabel} digitLabel={t.digit} />
        </div>

        <p className={cn("mt-4 flex items-center justify-center gap-2 text-sm", expired ? "font-medium text-crit" : "text-lp-body")} aria-live="polite">
          <Clock className="size-4" aria-hidden />
          {expired ? t.expired : `${t.expiresIn} ${mmss(remaining)}`}
        </p>

        <div className="mt-4 space-y-4">
          {errorBox}
          {notice && !error && <p className="text-center text-sm text-ok" aria-live="polite">{notice}</p>}
          <Button
            variant="dark"
            size="lg"
            className="w-full rounded-xl bg-as-navy hover:bg-as-night"
            loading={busy}
            disabled={expired || digits.some((d) => !d)}
            onClick={() => verify(digits.join(""))}
          >
            {t.verify} <ChevronRight className="size-5" aria-hidden />
          </Button>
          <div className="text-center">
            <button
              type="button"
              onClick={resend}
              disabled={resendWait > 0 || busy}
              className="min-h-11 px-2 text-[15px] font-semibold text-lp-blue underline underline-offset-4 disabled:text-ink-subtle disabled:no-underline"
            >
              {resendWait > 0 ? t.resendIn(resendWait) : t.resend}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-center font-sans text-[28px] font-bold leading-tight tracking-tight text-lp-ink md:text-[34px] lg:text-left">{t.title}</h1>
      <p className="mt-2 text-center text-[15px] text-lp-body lg:text-left">{t.lead}</p>

      <div className="mt-6 grid grid-cols-2 rounded-xl border border-line bg-surface p-1" role="tablist" aria-label={t.tabsLabel}>
        {(
          [
            ["phone", t.phoneTab, Smartphone],
            ["email", t.emailTab, Mail],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`tab-${key}`}
            aria-selected={method === key}
            aria-controls="signin-panel"
            onClick={() => {
              setMethod(key);
              setError(null);
            }}
            className={cn(
              "flex min-h-11 items-center justify-center gap-2 rounded-lg px-2 text-sm font-semibold transition-colors",
              method === key ? "bg-as-navy text-white" : "text-lp-ink hover:bg-lp-pill",
            )}
          >
            <Icon className="size-[18px] shrink-0" aria-hidden /> {label}
          </button>
        ))}
      </div>

      <form
        id="signin-panel"
        role="tabpanel"
        aria-labelledby={`tab-${method}`}
        className="mt-5 space-y-5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submitAddress();
        }}
      >
        {method === "phone" ? (
          <div>
            <label htmlFor="signin-phone" className="text-sm font-semibold text-lp-ink">{t.phoneLabel}</label>
            <div className="mt-2 flex min-h-12 rounded-xl border border-line bg-surface focus-within:border-lp-blue">
              <label className="relative flex shrink-0 items-center gap-2 border-r border-line pl-3 pr-8">
                <span className="sr-only">{t.countryLabel}</span>
                {country.code === "KE" && <KenyaFlag />}
                <span className="text-base font-medium tabular-nums text-lp-ink">+{country.dial}</span>
                <ChevronDown className="pointer-events-none absolute right-2.5 size-4 text-lp-ink" aria-hidden />
                <select
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value)}
                  className="absolute inset-0 cursor-pointer opacity-0"
                  aria-label={t.countryLabel}
                >
                  {COUNTRIES.map((c) => (
                    <option key={c.code} value={c.code}>{`${c.name} +${c.dial}`}</option>
                  ))}
                </select>
              </label>
              <input
                id="signin-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel-national"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={country.placeholder}
                aria-invalid={!!error || undefined}
                aria-describedby={error ? "signin-error" : undefined}
                className="min-w-0 flex-1 rounded-r-xl bg-transparent px-4 text-base tabular-nums text-lp-ink outline-offset-[-2px]"
              />
            </div>
          </div>
        ) : (
          <div>
            <label htmlFor="signin-email" className="text-sm font-semibold text-lp-ink">{t.emailLabel}</label>
            <input
              id="signin-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t.emailPlaceholder}
              aria-invalid={!!error || undefined}
              aria-describedby={error ? "signin-error" : undefined}
              className="mt-2 block min-h-12 w-full rounded-xl border border-line bg-surface px-4 text-base text-lp-ink focus:border-lp-blue"
            />
          </div>
        )}
        {errorBox}
        {!supabase && <p className="rounded-xl bg-off-soft px-3 py-2 text-sm text-off">{t.unconfigured}</p>}
        <Button
          type="submit"
          variant="dark"
          size="lg"
          className="w-full rounded-xl bg-as-navy hover:bg-as-night"
          loading={busy}
          disabled={!supabase}
        >
          {t.send} <ChevronRight className="size-5" aria-hidden />
        </Button>
      </form>

      <div className="mt-6 border-t border-line pt-4 text-center">
        <Link href="/" className="inline-flex min-h-11 items-center gap-1.5 px-2 text-[15px] font-semibold text-lp-blue hover:underline">
          <ChevronLeft className="size-5" aria-hidden /> {t.back}
        </Link>
      </div>
    </div>
  );
}
