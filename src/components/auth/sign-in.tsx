"use client";

import { CircleAlert } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Logo } from "@/components/brand/logo";
import { getSupabase } from "@/lib/supabase/client";
import { COPY, type Lang } from "@/lib/auth/copy";
import { cn } from "@/lib/cn";
import { OtpSignIn } from "./otp-sign-in";

const RIVER = { src: "/sim/river.jpg", alt: "The River Athi" };

function LangSwitch({ lang, className }: { lang: Lang; className?: string }) {
  return (
    <nav aria-label={COPY[lang].langLabel} className={cn("flex items-center gap-3 text-[15px] font-semibold", className)}>
      {(["en", "sw"] as const).map((l, i) => (
        <span key={l} className="flex items-center gap-3">
          {i > 0 && <span className="h-4 w-px bg-line" aria-hidden />}
          <Link
            href={l === "en" ? "/sign-in" : "/sign-in?lang=sw"}
            replace
            lang={l}
            aria-current={lang === l ? "true" : undefined}
            className={cn(
              "inline-flex min-h-11 min-w-11 items-center justify-center border-b-[3px] px-1",
              lang === l ? "border-lp-cyan text-lp-ink" : "border-transparent text-lp-body hover:text-lp-ink",
            )}
          >
            {l.toUpperCase()}
          </Link>
        </span>
      ))}
    </nav>
  );
}

function LegalLinks({ lang }: { lang: Lang }) {
  const t = COPY[lang];
  const q = lang === "sw" ? "?lang=sw" : "";
  return (
    <p className="mt-6 text-center text-xs leading-relaxed text-lp-body">
      {t.agree}{" "}
      <Link href={`/terms${q}`} className="font-medium text-lp-blue hover:underline">{t.terms}</Link> {t.and}{" "}
      <Link href={`/privacy${q}`} className="font-medium text-lp-blue hover:underline">{t.privacy}</Link>.
    </p>
  );
}

function SignInScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const lang: Lang = params.get("lang") === "sw" ? "sw" : "en";
  const t = COPY[lang];
  const inactive = params.get("ended") === "inactive";

  // The server alone decides where signed-in people go (src/proxy.ts). If this page is showing, the server found no
  // valid session, so any sign-in data left in this browser is stale: clear it here rather than redirect, so the
  // browser and the server can never send each other back and forth.
  // Next.js keeps a visited page alive in its cache, so returning here after a session would show the last sign-in
  // still in progress (old code, spinning button). Each time the page is shown, start a fresh form.
  const [visit, setVisit] = useState(0);
  useEffect(() => {
    void getSupabase()
      ?.auth.signOut({ scope: "local" })
      .finally(() => setVisit((v) => v + 1));
  }, []);

  return (
    <div lang={lang} className="min-h-dvh bg-lp-band lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      {/* Laptop: the River Athi panel */}
      <aside className="relative hidden overflow-hidden lg:block">
        <Image src={RIVER.src} alt={RIVER.alt} fill priority sizes="42vw" className="object-cover" />
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-lp-ink/85" aria-hidden />
        <Link href="/" aria-label="AquaSentinel website" className="absolute left-10 top-10 rounded-xl bg-white/85 px-4 py-3 backdrop-blur-sm">
          <Logo height={40} />
        </Link>
        <div className="absolute inset-x-10 bottom-14 text-white">
          <p className="max-w-md text-[clamp(36px,3.4vw,52px)] font-bold leading-[1.08] tracking-tight">{t.tagline}</p>
          <span className="mt-6 block h-1.5 w-24 rounded-full bg-lp-cyan" aria-hidden />
          <p className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-1 text-xl">
            {t.pillars.map((p, i) => (
              <span key={p} className="flex items-center gap-4">
                {i > 0 && <span className="size-1.5 rounded-full bg-white/80" aria-hidden />}
                {p}
              </span>
            ))}
          </p>
          <p className="mt-8 text-xs text-white/75">River Athi</p>
        </div>
      </aside>

      <main className="relative flex min-h-dvh flex-col lg:min-h-0">
        {/* Phone and tablet: the river on top with a soft edge */}
        <div className="relative h-52 shrink-0 overflow-hidden sm:h-64 lg:hidden">
          <Image src={RIVER.src} alt={RIVER.alt} fill priority sizes="100vw" className="object-cover object-[50%_35%]" />
          <svg viewBox="0 0 400 40" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 h-10 w-full text-lp-band" aria-hidden>
            <path d="M0 40V22C70 2 140 2 210 18s130 22 190 0v22z" fill="currentColor" />
          </svg>
          <div className="absolute right-4 top-3 rounded-full bg-white/85 px-2 backdrop-blur-sm">
            <LangSwitch lang={lang} />
          </div>
        </div>

        <div className="hidden justify-end px-12 pt-8 lg:flex">
          <LangSwitch lang={lang} />
        </div>

        <div className="flex flex-1 items-start justify-center px-4 pb-16 sm:px-6 lg:items-center lg:px-12 lg:pb-12">
          <div className="w-full max-w-[30rem]">
            <Link href="/" aria-label="AquaSentinel website" className="mx-auto -mt-2 mb-6 block w-fit lg:hidden">
              <Logo height={44} />
            </Link>
            <section className="rounded-3xl bg-surface p-5 shadow-card sm:p-8 lg:border lg:border-line lg:p-10">
              {inactive && (
                <p className="mb-5 flex gap-2 rounded-xl bg-warn-soft px-3 py-2 text-sm font-medium text-ink" role="status">
                  <CircleAlert className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
                  {t.accountInactive}
                </p>
              )}
              <OtpSignIn key={visit} lang={lang} onSignedIn={() => router.replace("/dashboard")} />
            </section>
            <LegalLinks lang={lang} />
          </div>
        </div>
      </main>
    </div>
  );
}

/** Sign-in (owner's desktop and iPhone mockups, 15 Dec 2026): River Athi, the logo and one sign-in card. */
export function SignIn() {
  return (
    <Suspense>
      <SignInScreen />
    </Suspense>
  );
}
