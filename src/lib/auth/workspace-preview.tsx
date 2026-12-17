"use client";

import { createContext, useContext } from "react";
import type { OrgMembership, Role } from "@/lib/auth/session";
import type { SiteStatus } from "@/lib/status";

/**
 * Switch Workspace (owner decision, 15 Dec 2026): the platform administrator previews each workspace for
 * demonstrations without signing in again. A preview is screen state only: it never changes a role, never writes to
 * the database and shows only data the administrator may already read under RLS (the simulated demonstration site).
 */
export type Workspace = "admin" | "county" | "company" | "committee" | "operator" | "technician" | "customer" | "community";

/** View as (owner decision, 17 Dec 2026): the four administrator categories, then service delivery and community. */
export const WORKSPACES: { key: Workspace; label: string; hint: string; group: "admin" | "service" }[] = [
  { key: "admin", label: "Super administrator", hint: "Your own view: the whole platform", group: "admin" },
  { key: "county", label: "County administrator", hint: "Oversight of a county's water systems", group: "admin" },
  { key: "company", label: "Water company administrator", hint: "A company and its water systems", group: "admin" },
  { key: "committee", label: "Water committee administrator", hint: "A community's water systems", group: "admin" },
  { key: "operator", label: "Operator", hint: "Runs a water system day to day", group: "service" },
  { key: "technician", label: "Technician", hint: "Repairs and jobs", group: "service" },
  { key: "customer", label: "Farmer / customer", hint: "A farm or household with its own account", group: "service" },
  { key: "community", label: "General community", hint: "SMS and noticeboards, no account needed", group: "service" },
];

/** Perspectives that need an organisation chosen (county, company, committee). */
export const ORG_WORKSPACES = ["county", "company", "committee"] as const;
export function isOrgWorkspace(w: Workspace | null): w is (typeof ORG_WORKSPACES)[number] {
  return !!w && (ORG_WORKSPACES as readonly string[]).includes(w);
}

export const WORKSPACE_LABEL = Object.fromEntries(WORKSPACES.map((w) => [w.key, w.label])) as Record<Workspace, string>;

/** The role whose screens a preview shows; null for workspaces without a signed-in role (customer, community). */
export function previewRole(workspace: Workspace, actual: Role): Role | null {
  if (workspace === "admin" || isOrgWorkspace(workspace)) return actual;
  if (workspace === "operator") return "operator";
  if (workspace === "technician") return "technician";
  return null;
}

/** Water-status message as a community member would read it by SMS or on the noticeboard (EN + SW). */
export function communityMessage(status: SiteStatus, site: string): { en: string; sw: string } {
  switch (status) {
    case "normal":
      return { en: `AquaSentinel: Water supply at ${site} is normal.`, sw: `AquaSentinel: Huduma ya maji ${site} iko kawaida.` };
    case "warning":
      return {
        en: `AquaSentinel: Water at ${site} may be reduced while the team checks a problem.`,
        sw: `AquaSentinel: Huenda maji yakapungua ${site} wakati timu inakagua tatizo.`,
      };
    case "needs_attention":
      return {
        en: `AquaSentinel: Water supply at ${site} is interrupted. The repair team has been alerted.`,
        sw: `AquaSentinel: Huduma ya maji ${site} imekatizwa. Timu ya matengenezo imearifiwa.`,
      };
    case "offline":
      return {
        en: `AquaSentinel: We cannot confirm the water status at ${site} right now. Check the noticeboard.`,
        sw: `AquaSentinel: Hatuwezi kuthibitisha hali ya maji ${site} kwa sasa. Angalia ubao wa matangazo.`,
      };
  }
}

export interface WorkspacePreviewState {
  /** The workspace being previewed, or null for the person's own workspace. Always null for non-admins. */
  preview: Workspace | null;
  /** The organisation viewed as, for the county, company and committee perspectives. */
  previewOrg: OrgMembership | null;
  /** The customer viewed as, for the Farmer / customer perspective (null: the first demonstration farm). */
  previewCustomer: PreviewCustomer | null;
  setPreview: (w: Workspace | null, org?: OrgMembership | null, customer?: PreviewCustomer | null) => void;
}

export interface PreviewCustomer {
  /** A customer record's id, or (member) a Farmer-role person's profile id. */
  id: string;
  name: string;
  member?: boolean;
}

export const WorkspacePreviewContext = createContext<WorkspacePreviewState>({ preview: null, previewOrg: null, previewCustomer: null, setPreview: () => {} });

export function useWorkspacePreview() {
  return useContext(WorkspacePreviewContext);
}
