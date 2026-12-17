"use client";

import { createContext, useContext } from "react";
import type { OrgMembership } from "@/lib/auth/session";

/**
 * Unified administration (owner decision, 17 Dec 2026): one dashboard architecture that adapts to who is looking.
 * Four administrator categories only, derived from the database (never stored twice):
 * Super administrator (platform), County, Water company and Water committee administrator (organisation_members).
 * Everyone else sees their water system ("site"). The database enforces access; this only decides what to show.
 */
export type Perspective = "super" | "county" | "company" | "committee" | "site";
export type ScopeOrg = OrgMembership;

export const PERSPECTIVE_LABEL: Record<Perspective, string> = {
  super: "Super administrator",
  county: "County administrator",
  company: "Water company administrator",
  committee: "Water committee administrator",
  site: "Water system",
};

export type AdminCategory = Exclude<Perspective, "site">;

export interface AdminScope {
  perspective: Perspective;
  /** The administrator category in force (own or viewed as); null for people who only work on a water system. */
  category: AdminCategory | null;
  /** The organisation in view (own, or chosen with View as); null for the platform and for plain members. */
  org: ScopeOrg | null;
  /** The water system in focus, when one is chosen (or the person's own system). */
  siteId: string | null;
  /** True while the Super administrator views another perspective: actions are off. */
  readOnly: boolean;
  /** Focus the whole scope (null) or one water system in it. */
  focusSite: (siteId: string | null) => void;
}

const ORDER: ScopeOrg["kind"][] = ["county", "company", "committee"];

/**
 * Decides the administrator category and the perspective from the person's account, View as and the chosen water
 * system. Pure and unit-tested. The category decides the sidebar; the perspective decides the dashboard (a focused
 * water system shows that system, inside the same category).
 */
export function resolvePerspective(input: {
  platformAdmin: boolean;
  organisations: ScopeOrg[];
  viewAs: ScopeOrg | null;
  focusedSite: string | null;
}): { perspective: Perspective; category: AdminCategory | null; org: ScopeOrg | null; readOnly: boolean } {
  const viewAs = input.platformAdmin ? input.viewAs : null;
  const own = [...input.organisations].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))[0] ?? null;
  const org = viewAs ?? (input.platformAdmin ? null : own);
  const category: AdminCategory | null = viewAs ? viewAs.kind : input.platformAdmin ? "super" : (own?.kind ?? null);
  return { perspective: input.focusedSite ? "site" : (category ?? "site"), category, org, readOnly: !!viewAs };
}

export const AdminScopeContext = createContext<AdminScope>({
  perspective: "site",
  category: null,
  org: null,
  siteId: null,
  readOnly: false,
  focusSite: () => {},
});

export function useAdminScope() {
  return useContext(AdminScopeContext);
}
