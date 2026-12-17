"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Layers, MapPin } from "lucide-react";
import { getSupabase } from "@/lib/supabase/client";
import { cn } from "@/lib/cn";

interface ScopeSite {
  id: string;
  name: string;
}

/**
 * Scope chip: the whole scope (platform or organisation) or one water system in it. Water systems come from the
 * database (scope_sites), so the list is exactly what the person may see.
 */
export function SiteMenu({
  name,
  scopeLabel,
  orgId,
  platform,
  fallbackSites,
  focused,
  onFocus,
}: {
  name: string;
  /** "Platform (all organisations)" or the organisation's name; null when the person only has water systems. */
  scopeLabel: string | null;
  orgId: string | null;
  platform: boolean;
  /** The person's own water systems (site members), used when there is no wider scope. */
  fallbackSites: ScopeSite[];
  focused: string | null;
  onFocus: (siteId: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [sites, setSites] = useState<ScopeSite[] | null>(scopeLabel ? null : fallbackSites);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !scopeLabel) return;
    let live = true;
    getSupabase()!
      .rpc("scope_sites", { p_org: platform ? null : orgId })
      .then(({ data, error }) => live && setSites(error ? [] : ((data ?? []) as ScopeSite[])));
    return () => {
      live = false;
    };
  }, [open, scopeLabel, orgId, platform]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const choose = (id: string | null) => {
    onFocus(id);
    setOpen(false);
  };
  const row = (selected: boolean) =>
    cn("flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-sm font-medium", selected ? "bg-info-soft" : "hover:bg-surface-muted");

  return (
    <div ref={ref} className="relative hidden shrink-0 md:block">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="inline-flex min-h-10 items-center gap-2 rounded-full border border-line bg-surface px-4 text-sm font-medium hover:bg-surface-muted"
      >
        {!focused && scopeLabel && <Layers className="size-4 text-accent" aria-hidden />}
        <span className="max-w-72 truncate">{name}</span>
        {(focused || !scopeLabel) && <span className="size-1.5 rounded-full bg-ok" aria-hidden />}
        <ChevronDown className={cn("size-4 text-ink-muted transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute left-0 top-full z-40 mt-2 max-h-[70dvh] w-80 overflow-y-auto rounded-2xl border border-line bg-surface p-2 shadow-card">
          {scopeLabel && (
            <button role="menuitemradio" aria-checked={!focused} onClick={() => choose(null)} className={row(!focused)}>
              <Layers className="size-4 text-accent" aria-hidden />
              <span className="flex-1 truncate">{scopeLabel}</span>
              {!focused && <Check className="size-4 text-accent" aria-hidden />}
            </button>
          )}
          <p className="px-3 pb-1 pt-2 text-xs font-medium text-ink-muted">Water systems</p>
          {sites === null && <p className="px-3 py-2 text-sm text-ink-muted">Loading…</p>}
          {sites?.length === 0 && <p className="px-3 py-2 text-sm text-ink-muted">No water systems linked yet.</p>}
          {sites?.map((s) => {
            const selected = focused === s.id || (!scopeLabel && sites.length === 1);
            return (
              <button key={s.id} role="menuitemradio" aria-checked={selected} onClick={() => choose(s.id)} className={row(selected)}>
                <MapPin className="size-4 text-accent" aria-hidden />
                <span className="flex-1 truncate">{s.name}</span>
                {selected && <Check className="size-4 text-accent" aria-hidden />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
