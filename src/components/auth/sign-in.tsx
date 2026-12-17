"use client";

import { ChartColumn, CircleAlert, MapPin, ShieldCheck, Target, Users } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Logo } from "@/components/brand/logo";
import { getSupabase } from "@/lib/supabase/client";
import { COPY, type Lang } from "@/lib/auth/copy";
import { cn } from "@/lib/cn";
import { OtpSignIn } from "./otp-sign-in";

/** A frame of the owner's River Athi footage (public/landing/river-athi.mp4, 8.5 s). */
const RIVER = { src: "/sign-in/river-athi.jpg", alt: "The River Athi" };
const FEATURE_ICONS = [Target, ChartColumn, Users] as const;

function LangSwitch({ lang }: { lang: Lang }) {
  return (
    <nav aria-label={COPY[lang].langLabel} className="flex items-center gap-2 rounded-full bg-white/90 px-2 text-[15px] font-semibold shadow-sm backdrop-blur-sm">
      {(["en", "sw"] as const).map((l, i) => (
        <span key={l} className="flex items-center gap-2">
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

function Features({ lang, className }: { lang: Lang; className?: string }) {
  const t = COPY[lang];
  return (
    <ul className={cn("relative space-y-6 text-white", className)}>
      <span className="absolute bottom-8 left-[27px] top-8 w-0.5 bg-white/70" aria-hidden />
      {t.features.map((f, i) => {
        const Icon = FEATURE_ICONS[i];
        return (
          <li key={f.title} className="relative flex items-center gap-5">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-full border-[3px] border-as-teal bg-white shadow-md">
              <Icon className="size-7 text-[var(--accent-ink)]" strokeWidth={2.25} aria-hidden />
            </span>
            <span className="min-w-0 [text-shadow:0_1px_6px_rgb(4_31_58/0.55)]">
              <span className="block text-lg font-bold leading-tight sm:text-xl xl:text-lg">{f.title}</span>
              <span className="mt-1 block text-[15px] leading-snug text-white/90 sm:text-base">{f.detail}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Place({ lang, className }: { lang: Lang; className?: string }) {
  const t = COPY[lang];
  return (
    <p className={cn("flex items-center gap-4 text-white [text-shadow:0_1px_6px_rgb(4_31_58/0.55)]", className)}>
      <MapPin className="size-8 shrink-0" strokeWidth={2.25} aria-hidden />
      <span className="h-11 w-px bg-white/80" aria-hidden />
      <span>
        <span className="block text-lg font-bold leading-tight sm:text-xl">{t.place}</span>
        <span className="block text-[15px] text-white/90">{t.region}</span>
      </span>
    </p>
  );
}

function Wave() {
  return (
    <svg viewBox="0 0 1440 110" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 bottom-0 h-16 w-full sm:h-24" aria-hidden>
      <defs>
        <linearGradient id="signin-wave" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#0a5f70" />
          <stop offset="1" stopColor="#0d8ca6" />
        </linearGradient>
      </defs>
      <path d="M0 52C220 22 420 22 640 48s470 44 800-26v88H0z" fill="#26b3cf" opacity="0.55" />
      <path d="M0 70c240-34 470-30 720-6s470 26 720-22v68H0z" fill="url(#signin-wave)" />
    </svg>
  );
}

function SignInScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const lang: Lang = params.get("lang") === "sw" ? "sw" : "en";
  const t = COPY[lang];
  const inactive = params.get("ended") === "inactive";
  const q = lang === "sw" ? "?lang=sw" : "";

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
    <div lang={lang} className="relative isolate flex min-h-dvh flex-col overflow-hidden bg-as-night">
      {/* River Athi, full screen, with soft shade where white text sits */}
      <Image src={RIVER.src} alt={RIVER.alt} fill priority sizes="100vw" className="-z-10 object-cover object-[50%_45%]" />
      <div className="absolute inset-y-0 left-0 -z-10 w-1/2 bg-gradient-to-r from-as-night/40 to-transparent" aria-hidden />
      <div className="absolute inset-x-0 bottom-0 -z-10 h-1/2 bg-gradient-to-t from-as-night/65 to-transparent" aria-hidden />

      <header className="flex justify-end px-4 pt-4 sm:px-6 xl:absolute xl:right-0 xl:top-0 xl:z-10">
        <LangSwitch lang={lang} />
      </header>

      <main className="flex flex-1 items-center justify-center px-4 pb-8 pt-3 sm:px-6 xl:py-12">
        <section className="w-full max-w-[40rem] rounded-[2rem] bg-white/[0.97] px-4 py-7 shadow-[0_24px_60px_rgb(4_31_58/0.35)] sm:px-10 sm:py-9 lg:px-10">
          <Link href="/" aria-label="AquaSentinel website" className="mx-auto block w-fit">
            <Logo height={58} className="max-sm:!h-12" />
            <span className="mt-1 block text-center text-[13px] leading-tight text-lp-body sm:-mt-1 sm:whitespace-nowrap sm:pl-[27%] sm:text-left sm:text-[15px]">{t.platform}</span>
          </Link>
          {inactive && (
            <p className="mt-6 flex gap-2 rounded-xl bg-warn-soft px-3 py-2 text-sm font-medium text-ink" role="status">
              <CircleAlert className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
              {t.accountInactive}
            </p>
          )}
          <div className="mt-5">
            <OtpSignIn key={visit} lang={lang} onSignedIn={() => router.replace("/dashboard")} />
          </div>
          <div className="mt-5 flex items-start gap-4 rounded-2xl bg-lp-pill/70 px-4 py-3.5 sm:px-6">
            <ShieldCheck className="mt-0.5 size-8 shrink-0 text-as-teal-strong" strokeWidth={1.75} aria-hidden />
            <p className="text-sm leading-relaxed text-lp-body sm:text-[15px]">
              <b className="block font-semibold text-lp-ink">{t.secure}</b>
              {t.agree}{" "}
              <Link href={`/terms${q}`} className="font-medium text-lp-blue hover:underline">{t.terms}</Link> {t.and}{" "}
              <Link href={`/privacy${q}`} className="font-medium text-lp-blue hover:underline">{t.privacy}</Link>.
            </p>
          </div>
        </section>
      </main>

      {/* Laptop: beside the card, as in the mockup. Phone and tablet: under the card. */}
      <Features lang={lang} className="mx-auto w-full max-w-[40rem] px-6 pb-8 xl:absolute xl:left-[clamp(2rem,4vw,5rem)] xl:top-[49%] xl:mx-0 xl:w-auto xl:max-w-[calc(50vw-24.5rem)] xl:p-0" />
      <Place lang={lang} className="mx-auto w-full max-w-[40rem] px-6 pb-24 sm:pb-28 xl:absolute xl:bottom-[6.5rem] xl:left-[clamp(2.5rem,3.6vw,4rem)] xl:mx-0 xl:w-auto xl:p-0" />
      <Wave />
    </div>
  );
}

/** Sign-in (owner's mockup, 17 Dec 2026): River Athi full screen, one centred sign-in card, three benefits, the place. */
export function SignIn() {
  return (
    <Suspense>
      <SignInScreen />
    </Suspense>
  );
}
