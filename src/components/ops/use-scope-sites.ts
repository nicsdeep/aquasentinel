"use client";

import { useCallback } from "react";
import { useAdminScope } from "@/lib/auth/admin-scope";
import { useSession } from "@/lib/auth/session";
import { useWorkspacePreview } from "@/lib/auth/workspace-preview";
import { must, useLive } from "@/lib/comms/use-live";
import type { SiteStatus } from "@/lib/status";
import { getSupabase } from "@/lib/supabase/client";

export interface ScopeSite {
  id: string;
  name: string;
  location: string;
  timezone: string;
  is_simulated: boolean;
  latitude: number | null;
  longitude: number | null;
  location_source: string | null;
  status: SiteStatus;
  active_incidents: number;
  last_reading_at: string | null;
}

/**
 * The water systems in the current scope: the database decides by role and organisation link (RLS); during View as an
 * organisation, only that organisation's linked systems. Live through Realtime (incidents, organisation links).
 */
export function useScopeSites() {
  const scope = useAdminScope();
  const orgId = scope.org?.id ?? null;
  return useLive<ScopeSite[]>(null, ["incidents", "organisation_sites"], async () => {
    const db = getSupabase()!;
    let ids: string[] | null = null;
    if (orgId) ids = (must(await db.rpc("scope_sites", { p_org: orgId })) as { id: string }[]).map((x) => x.id);
    let q = db.from("sites").select("id, name, location, timezone, is_simulated, latitude, longitude, location_source").order("name");
    let st = db.from("site_status").select("site_id, status, active_incidents, last_reading_at");
    if (ids) { q = q.in("id", ids); st = st.in("site_id", ids); }
    const [sites, status] = await Promise.all([q, st]);
    const byId = new Map((must(status) as { site_id: string; status: SiteStatus; active_incidents: number; last_reading_at: string | null }[]).map((s) => [s.site_id, s]));
    return (must(sites) as Omit<ScopeSite, "status" | "active_incidents" | "last_reading_at">[]).map((s) => ({
      ...s, status: byId.get(s.id)?.status ?? "offline", active_incidents: byId.get(s.id)?.active_incidents ?? 0, last_reading_at: byId.get(s.id)?.last_reading_at ?? null,
    }));
  });
}

/** Whether the person may plan work and edit infrastructure on a water system (the database checks again). */
export function useCanManage() {
  const session = useSession();
  const scope = useAdminScope();
  const { preview } = useWorkspacePreview();
  return useCallback((siteId: string) => {
    if (session.status !== "signed_in" || preview || scope.readOnly) return false;
    if (session.profile?.isPlatformAdmin) return true;
    if (scope.category === "company" || scope.category === "committee") return true;
    const role = session.memberships.find((m) => m.siteId === siteId)?.role;
    return role === "admin" || role === "operator" || role === "committee";
  }, [session, scope.readOnly, scope.category, preview]);
}
