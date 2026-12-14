"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChevronRight, LayoutDashboard, Menu, UserRound, X } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { HEADER_NAV, SITE_NAV, SITE_SECONDARY } from "@/lib/site/content";
import { getSupabase } from "@/lib/supabase/client";
import { cn } from "@/lib/cn";
import { siteContainer } from "./layout";
import { SiteSearchButton, SiteSearchField } from "./site-search";

/** Signed-in visitors keep their role-based experience: offer their dashboard instead of Sign In. */
function useSignedIn() {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    getSupabase()?.auth.getSession().then(({ data }) => setSignedIn(!!data.session));
  }, []);
  return signedIn;
}

const isActive = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

/**
 * Shared public header (homepage, content pages and policy pages for visitors).
 * Laptop: logo, Home and Who We Are, a search field and Sign In. Tablet: search icon and menu added. Phone: logo,
 * search icon and a menu button that opens a native modal drawer
 * (focus is trapped and returned, Escape closes it, it closes itself after navigation).
 */
export function SiteHeader() {
  const pathname = usePathname();
  const signedIn = useSignedIn();
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const cta = signedIn ? { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard } : { href: "/sign-in", label: "Sign In", icon: UserRound };

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
    document.documentElement.style.overflow = open ? "hidden" : "";
    return () => {
      document.documentElement.style.overflow = "";
    };
  }, [open]);

  // Close the drawer whenever the page changes (including browser back / forward).
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    if (open) setOpen(false);
  }

  return (
    <header className="relative z-30 bg-white">
      <div className={cn(siteContainer, "flex h-16 items-center gap-2 md:h-[76px]")}>
        <Link href="/" aria-label="AquaSentinel home" className="shrink-0">
          <Logo height={52} className="hidden md:block" />
          <Logo height={40} className="md:hidden" />
        </Link>
        <nav className="ml-8 hidden items-center gap-7 md:flex" aria-label="Main">
          {HEADER_NAV.map((n) => {
            const active = n.href === "/" ? pathname === "/" : isActive(pathname, n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative py-2 text-[16px] transition-colors hover:text-lp-blue",
                  active
                    ? "font-semibold text-lp-ink after:absolute after:inset-x-0 after:-bottom-1 after:h-[2px] after:rounded-full after:bg-lp-cyan"
                    : "text-lp-body",
                )}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-2 md:gap-3">
          <SiteSearchField className="hidden w-[240px] lg:block xl:w-[260px]" />
          <SiteSearchButton className="lg:hidden" />
          <Link href={cta.href} className="hidden h-11 items-center rounded-lg bg-lp-blue-deep px-5 text-[15px] font-medium text-white transition hover:brightness-110 md:inline-flex">
            {cta.label}
          </Link>
          <button
            onClick={() => setOpen(true)}
            className="-mr-1.5 grid size-11 place-items-center rounded-lg text-lp-ink lg:hidden"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls="site-menu"
            aria-label="Open menu"
          >
            <Menu className="size-7" strokeWidth={2.2} aria-hidden />
          </button>
        </div>
      </div>

      <dialog
        id="site-menu"
        ref={dialog}
        aria-label="Menu"
        onClose={() => setOpen(false)}
        onClick={(e) => e.target === dialog.current && setOpen(false)}
        className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-dvh w-[min(23rem,90vw)] max-w-none overflow-hidden rounded-l-[28px] bg-white p-0 text-lp-ink shadow-2xl backdrop:bg-lp-ink/45 open:flex open:flex-col"
      >
        <div className="flex shrink-0 items-center justify-between px-6 pb-5 pt-7">
          <Logo height={40} />
          <button onClick={() => setOpen(false)} className="-mr-2 grid size-12 place-items-center rounded-xl hover:bg-lp-band" aria-label="Close menu" autoFocus>
            <X className="size-7" strokeWidth={2} aria-hidden />
          </button>
        </div>
        <nav className="px-6" aria-label="Site">
          <ul className="border-t border-[#e3edf2]">
            {[...SITE_NAV, ...SITE_SECONDARY].map((n) => {
              const active = isActive(pathname, n.href);
              const Icon = n.icon;
              return (
                <li key={n.href} className="border-b border-[#e3edf2]">
                  <Link
                    href={n.href}
                    onClick={() => setOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={cn("flex min-h-[64px] items-center gap-5 text-[18px] transition-colors", active ? "font-semibold text-lp-blue" : "text-lp-ink hover:text-lp-blue")}
                  >
                    <Icon className="size-7 shrink-0 text-lp-cyan" strokeWidth={1.6} aria-hidden />
                    <span className="flex-1">{n.label}</span>
                    <ChevronRight className="size-5 text-lp-body/60" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
          <Link href={cta.href} onClick={() => setOpen(false)} className="mt-8 flex h-14 items-center justify-center gap-3 rounded-2xl bg-lp-blue-deep text-[18px] font-medium text-white shadow-sm transition hover:brightness-110">
            <cta.icon className="size-5" aria-hidden /> {cta.label}
          </Link>
        </nav>
        <svg className="mt-auto h-40 w-full shrink-0" viewBox="0 0 400 160" preserveAspectRatio="none" aria-hidden>
          <path d="M0 70C90 40 170 50 250 72s110 18 150-12v100H0Z" fill="#bfe8f5" opacity="0.8" />
          <path d="M0 104C80 80 160 88 240 106s120 14 160-14v68H0Z" fill="#5fd0ea" opacity="0.7" />
          <path d="M0 132C90 112 180 120 260 134s100 8 140-8v34H0Z" fill="#7fdaf0" />
        </svg>
      </dialog>
    </header>
  );
}
