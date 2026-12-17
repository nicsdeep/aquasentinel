"use client";

import { useEffect, useRef, useState } from "react";
import { Building2, Check, ChevronDown, Landmark, Layers, MapPin, Sprout, UsersRound, type LucideIcon } from "lucide-react";
import { useViewAs } from "@/components/admin/workspace-switch";
import { useWorkspacePreview, type PreviewCustomer } from "@/lib/auth/workspace-preview";
import type { OrgMembership } from "@/lib/auth/session";
import { getSupabase } from "@/lib/supabase/client";
import { cn } from "@/lib/cn";

interface ScopeOrgRow extends OrgMembership {
  site_count: number;
}
interface FarmerRow {
  customer_id: string | null;
  profile_id: string | null;
  name: string;
  site_name: string;
  has_account: boolean;
}

const ORG_GROUPS: { kind: OrgMembership["kind"]; title: string; icon: LucideIcon }[] = [
  { kind: "county", title: "Counties", icon: Landmark },
  { kind: "company", title: "Water companies", icon: Building2 },
  { kind: "committee", title: "Water committees", icon: UsersRound },
];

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
  viewAs = false,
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
  /** Super administrator: also switch to a county, water company, water committee or farmer view (View as). */
  viewAs?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [orgs, setOrgs] = useState<ScopeOrgRow[] | null>(null);
  const [farmers, setFarmers] = useState<FarmerRow[] | null>(null);
  const pick = useViewAs();
  const { preview, previewOrg, previewCustomer } = useWorkspacePreview();

  useEffect(() => {
    if (!open || !viewAs) return;
    let live = true;
    const db = getSupabase()!;
    void Promise.all([db.rpc("admin_scopes"), db.rpc("farmer_people", { p_site: null })]).then(([o, f]) => {
      if (!live) return;
      setOrgs(o.error ? [] : ((o.data ?? []) as ScopeOrgRow[]));
      setFarmers(f.error ? [] : ((f.data ?? []) as FarmerRow[]));
    });
    return () => {
      live = false;
    };
  }, [open, viewAs]);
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

  const choose = async (id: string | null) => {
    setOpen(false);
    // Leaving a farmer preview (or, for the whole platform, any View as) first returns to the administrator's own view.
    if (preview === "customer" || (id === null && preview)) await pick("admin");
    onFocus(id);
  };
  const view = async (w: "county" | "company" | "committee" | "customer", org: OrgMembership | null, customer: PreviewCustomer | null = null) => {
    setOpen(false);
    await pick(w, org, customer);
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
            <button role="menuitemradio" aria-checked={!focused && !preview} onClick={() => void choose(null)} className={row(!focused && (!viewAs || !preview))}>
              <Layers className="size-4 text-accent" aria-hidden />
              <span className="flex-1 truncate">{viewAs ? "Platform (all organisations)" : scopeLabel}</span>
              {!focused && (!viewAs || !preview) && <Check className="size-4 text-accent" aria-hidden />}
            </button>
          )}
          {viewAs && ORG_GROUPS.map((g) => {
            const list = (orgs ?? []).filter((o) => o.kind === g.kind);
            if (orgs && list.length === 0) return null;
            return (
              <div key={g.kind}>
                <p className="px-3 pb-1 pt-2 text-xs font-medium text-ink-muted">{g.title}</p>
                {orgs === null && <p className="px-3 py-2 text-sm text-ink-muted">Loading…</p>}
                {list.map((o) => {
                  const selected = previewOrg?.id === o.id;
                  return (
                    <button key={o.id} role="menuitemradio" aria-checked={selected} onClick={() => void view(o.kind, { id: o.id, kind: o.kind, name: o.name })} className={row(selected)}>
                      <g.icon className="size-4 text-accent" aria-hidden />
                      <span className="min-w-0 flex-1 truncate">{o.name}</span>
                      {selected ? <Check className="size-4 text-accent" aria-hidden /> : <span className="shrink-0 text-xs text-ink-muted">{o.site_count} {o.site_count === 1 ? "system" : "systems"}</span>}
                    </button>
                  );
                })}
              </div>
            );
          })}
          {viewAs && farmers && farmers.length > 0 && (
            <div>
              <p className="px-3 pb-1 pt-2 text-xs font-medium text-ink-muted">Farmers and customers</p>
              {farmers.map((f) => {
                const id = (f.customer_id ?? f.profile_id)!;
                const selected = preview === "customer" && previewCustomer?.id === id;
                return (
                  <button key={id} role="menuitemradio" aria-checked={selected} onClick={() => void view("customer", null, { id, name: f.name, member: !f.customer_id })} className={row(selected)}>
                    <Sprout className="size-4 text-accent" aria-hidden />
                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                    {selected ? <Check className="size-4 text-accent" aria-hidden /> : f.has_account && <span className="shrink-0 text-xs text-ink-muted">Has an account</span>}
                  </button>
                );
              })}
            </div>
          )}
          <p className="px-3 pb-1 pt-2 text-xs font-medium text-ink-muted">Water systems</p>
          {sites === null && <p className="px-3 py-2 text-sm text-ink-muted">Loading…</p>}
          {sites?.length === 0 && <p className="px-3 py-2 text-sm text-ink-muted">No water systems linked yet.</p>}
          {sites?.map((s) => {
            const selected = focused === s.id || (!scopeLabel && sites.length === 1);
            return (
              <button key={s.id} role="menuitemradio" aria-checked={selected} onClick={() => void choose(s.id)} className={row(selected)}>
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
