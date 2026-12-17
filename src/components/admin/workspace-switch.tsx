"use client";

import { useEffect, useState } from "react";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { getSupabase } from "@/lib/supabase/client";
import type { OrgMembership } from "@/lib/auth/session";
import { WORKSPACES, isOrgWorkspace, useWorkspacePreview, type PreviewCustomer, type Workspace } from "@/lib/auth/workspace-preview";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";

interface ScopeRow extends OrgMembership {
  county_name: string | null;
  site_count: number;
}

/**
 * View as (Super administrator): switch perspective without signing out. Read-only preview: no role change, no
 * writes; starting and ending a View as is audited in the database (admin_view_as).
 */
/**
 * Starts (or ends) a View as. Viewing as an organisation is audited first (start, and end when leaving one); the
 * preview starts only once the database recorded it. Service previews (operator, technician, farmer, community) show
 * screens only. Used by the account menu and the scope menu in the top bar.
 */
export function useViewAs() {
  const router = useRouter();
  const { notify } = useToast();
  const { previewOrg, setPreview } = useWorkspacePreview();
  return async function pick(w: Workspace, org: OrgMembership | null = null, customer: PreviewCustomer | null = null) {
    if (org || previewOrg) {
      const { data, error } = await getSupabase()!.rpc("admin_view_as", { p_org: org?.id ?? null });
      if (error || data !== "ok") {
        notify("error", "View as could not start. Check your connection and try again.");
        return false;
      }
    }
    setPreview(w === "admin" ? null : w, org, customer);
    router.push("/dashboard");
    return true;
  };
}

export function WorkspaceSwitch({ onPicked }: { onPicked: () => void }) {
  const viewAs = useViewAs();
  const { preview, previewOrg } = useWorkspacePreview();
  const current: Workspace = preview ?? "admin";
  const [orgs, setOrgs] = useState<ScopeRow[] | null>(null);
  const [open, setOpen] = useState<Workspace | null>(isOrgWorkspace(preview) ? preview : null);

  useEffect(() => {
    let live = true;
    getSupabase()!.rpc("admin_scopes").then(({ data, error }) => {
      if (live) setOrgs(error ? [] : ((data ?? []) as ScopeRow[]));
    });
    return () => {
      live = false;
    };
  }, []);

  async function pick(w: Workspace, org: OrgMembership | null = null) {
    if (await viewAs(w, org)) onPicked();
  }

  return (
    <div role="radiogroup" aria-label="View as" className="grid gap-1">
      {WORKSPACES.map((w, i) => {
        const needsOrg = isOrgWorkspace(w.key);
        const choices = needsOrg ? (orgs ?? []).filter((o) => o.kind === w.key) : [];
        const expanded = open === w.key;
        return (
          <div key={w.key}>
            {i > 0 && WORKSPACES[i - 1].group !== w.group && <p className="mt-2 px-3 pb-1 text-xs font-medium text-ink-muted">Service delivery and community</p>}
            <button
              type="button"
              role={needsOrg ? undefined : "radio"}
              aria-checked={needsOrg ? undefined : current === w.key}
              aria-expanded={needsOrg ? expanded : undefined}
              onClick={() => (needsOrg ? setOpen(expanded ? null : w.key) : void pick(w.key))}
              className={cn(
                "flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors",
                current === w.key ? "bg-info-soft" : "hover:bg-surface-muted",
              )}
            >
              <span className="grid size-5 shrink-0 place-items-center">
                {current === w.key && <Check className="size-4 text-accent" aria-hidden />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink">{w.label}</span>
                <span className="block text-xs text-ink-muted">
                  {current === w.key && previewOrg ? previewOrg.name : w.hint}
                </span>
              </span>
              {needsOrg && (expanded ? <ChevronDown className="size-4 text-ink-muted" aria-hidden /> : <ChevronRight className="size-4 text-ink-muted" aria-hidden />)}
            </button>
            {needsOrg && expanded && (
              <div className="mb-1 ml-8 grid gap-1 border-l border-line pl-2">
                {orgs === null && <p className="px-3 py-2 text-xs text-ink-muted">Loading…</p>}
                {orgs !== null && choices.length === 0 && (
                  <p className="px-3 py-2 text-xs text-ink-muted">None yet. Add one in Organisations.</p>
                )}
                {choices.map((o) => (
                  <button key={o.id} type="button" role="radio" aria-checked={previewOrg?.id === o.id}
                    onClick={() => void pick(w.key, { id: o.id, kind: o.kind, name: o.name })}
                    className={cn("flex min-h-10 items-center gap-2 rounded-lg px-3 text-left text-sm",
                      previewOrg?.id === o.id ? "bg-info-soft font-semibold" : "hover:bg-surface-muted")}>
                    <span className="min-w-0 flex-1 truncate">{o.name}</span>
                    <span className="shrink-0 text-xs text-ink-muted">{o.site_count} {o.site_count === 1 ? "system" : "systems"}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
