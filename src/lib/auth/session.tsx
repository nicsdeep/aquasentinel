"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { getSupabase } from "@/lib/supabase/client";

export type Role = "operator" | "technician" | "committee" | "admin" | "farmer";

export interface Membership {
  siteId: string;
  role: Role;
  siteName: string;
  timezone: string;
  isSimulated: boolean;
}

/** An organisation the person administers (county, water company or water committee). */
export interface OrgMembership {
  id: string;
  kind: "county" | "company" | "committee";
  name: string;
}

export interface Profile {
  id: string;
  fullName: string;
  locale: "en" | "sw";
  isDemo: boolean;
  /** Platform administrator: may switch their own role and manage users (Users screen). */
  isPlatformAdmin: boolean;
}

type SessionState =
  | { status: "loading" }
  /** `inactive`: the account was suspended, made inactive or deleted by an administrator. */
  | { status: "signed_out"; reason?: "inactive" }
  | { status: "unconfigured" }
  | { status: "signed_in"; user: User; profile: Profile | null; memberships: Membership[]; organisations: OrgMembership[]; customer: CustomerAccount | null };

/** A farmer's or household's own account (customers.profile_id): they see only their own water and bills. */
export interface CustomerAccount {
  id: string;
  siteId: string;
}

const SessionContext = createContext<(SessionState & { signOut: () => Promise<void>; refresh: () => Promise<void> }) | null>(null);

interface MembershipRow {
  site_id: string;
  role: Role;
  sites: { name: string; timezone: string; is_simulated: boolean } | null;
}

async function loadAccount(user: User) {
  const supabase = getSupabase()!;
  const [{ data: profile }, { data: rows }, { data: orgRows }, { data: customerRow }] = await Promise.all([
    supabase.from("profiles").select("id, full_name, locale, is_demo, is_platform_admin, account_status").eq("id", user.id).maybeSingle(),
    supabase.from("site_members").select("site_id, role, sites(name, timezone, is_simulated)").eq("user_id", user.id),
    supabase.from("organisation_members").select("organisations(id, kind, name)").eq("user_id", user.id).is("ended_at", null),
    supabase.from("customers").select("id, site_id").eq("profile_id", user.id).eq("status", "active").limit(1).maybeSingle(),
  ]);
  return {
    active: !profile || profile.account_status === "active",
    profile: profile
      ? { id: profile.id, fullName: profile.full_name, locale: profile.locale, isDemo: profile.is_demo, isPlatformAdmin: profile.is_platform_admin }
      : null,
    memberships: ((rows ?? []) as unknown as MembershipRow[]).map((r) => ({
      siteId: r.site_id,
      role: r.role,
      siteName: r.sites?.name ?? "Site",
      timezone: r.sites?.timezone ?? "Africa/Nairobi",
      isSimulated: r.sites?.is_simulated ?? false,
    })),
    organisations: ((orgRows ?? []) as unknown as { organisations: OrgMembership | null }[])
      .map((r) => r.organisations)
      .filter((o): o is OrgMembership => !!o),
    customer: customerRow ? { id: (customerRow as { id: string }).id, siteId: (customerRow as { site_id: string }).site_id } : null,
  };
}

/** Current user, profile and site roles. Access control itself is enforced in the database (RLS). */
export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<SessionState>(() =>
    getSupabase() ? { status: "loading" } : { status: "unconfigured" },
  );

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return;
    let active = true;
    const apply = async (user: User | null) => {
      if (!user) {
        // Keep the reason if the session was ended because the account is no longer active.
        if (active) setState((s) => (s.status === "signed_out" ? s : { status: "signed_out" }));
        return;
      }
      const { active: accountActive, ...account } = await loadAccount(user);
      if (!accountActive) return endInactive();
      if (active) setState({ status: "signed_in", user, ...account });
    };
    // A suspended, inactive or deleted account: the database already refuses its data; end the session here too.
    const endInactive = async () => {
      if (active) setState({ status: "signed_out", reason: "inactive" });
      await supabase.auth.signOut({ scope: "local" });
    };
    supabase.auth.getUser().then(({ data, error }) => (/banned/i.test(error?.message ?? "") ? endInactive() : apply(data.user)));
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") apply(null);
      if (event === "SIGNED_IN" && session?.user) apply(session.user);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
      // Next.js keeps the app alive in its cache after sign-out. When it is shown again (a new sign-in in the same
      // tab), it must check the new session first, not act on the old "signed out" and send the person back.
      setState((s) => (s.status === "unconfigured" ? s : { status: "loading" }));
    };
  }, []);

  // Role and account changes made by an administrator (role, suspension, deletion) apply live, without a reload.
  const userId = state.status === "signed_in" ? state.user.id : null;
  const refresh = useCallback(async () => {
    const supabase = getSupabase();
    const { data, error } = (await supabase?.auth.getUser()) ?? { data: { user: null }, error: null };
    if (!data.user) {
      // Supabase Auth refuses a banned (suspended, inactive or deleted) account: say why on the sign-in page.
      const banned = /banned/i.test(error?.message ?? "");
      setState(banned ? { status: "signed_out", reason: "inactive" } : { status: "signed_out" });
      if (banned) await supabase?.auth.signOut({ scope: "local" });
      return;
    }
    const { active, ...account } = await loadAccount(data.user);
    if (!active) {
      setState({ status: "signed_out", reason: "inactive" });
      await supabase?.auth.signOut({ scope: "local" });
      return;
    }
    setState({ status: "signed_in", user: data.user, ...account });
  }, []);
  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase || !userId) return;
    const channel = supabase
      .channel(`members-${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "site_members", filter: `user_id=eq.${userId}` }, () => void refresh())
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "profiles", filter: `id=eq.${userId}` }, () => void refresh())
      .on("postgres_changes", { event: "*", schema: "public", table: "organisation_members", filter: `user_id=eq.${userId}` }, () => void refresh())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, refresh]);

  const signOut = useCallback(async () => {
    await getSupabase()?.auth.signOut();
  }, []);

  const value = useMemo(() => ({ ...state, signOut, refresh }), [state, signOut, refresh]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside <SessionProvider>");
  return ctx;
}

export const ROLE_LABEL: Record<Role, string> = {
  operator: "Operator",
  technician: "Technician",
  committee: "Water committee",
  admin: "Administrator",
  farmer: "Farmer",
};
