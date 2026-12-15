"use client";

import { createContext, useContext } from "react";
import type { Role } from "@/lib/auth/session";
import type { SiteStatus } from "@/lib/status";

/**
 * Switch Workspace (owner decision, 15 Dec 2026): the platform administrator previews each workspace for
 * demonstrations without signing in again. A preview is screen state only: it never changes a role, never writes to
 * the database and shows only data the administrator may already read under RLS (the simulated demonstration site).
 */
export type Workspace = "admin" | "operator" | "technician" | "customer" | "community";

export const WORKSPACES: { key: Workspace; label: string; hint: string }[] = [
  { key: "admin", label: "System Administrator", hint: "Your own workspace" },
  { key: "operator", label: "Owner / Operator", hint: "Water committee and operators" },
  { key: "technician", label: "Technician", hint: "Repairs and jobs" },
  { key: "customer", label: "Registered Customer", hint: "Households and farms with an account" },
  { key: "community", label: "General Community", hint: "SMS and noticeboards, no account needed" },
];

export const WORKSPACE_LABEL = Object.fromEntries(WORKSPACES.map((w) => [w.key, w.label])) as Record<Workspace, string>;

/** The role whose screens a preview shows; null for workspaces without a signed-in role (customer, community). */
export function previewRole(workspace: Workspace, actual: Role): Role | null {
  if (workspace === "admin") return actual;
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
  setPreview: (w: Workspace | null) => void;
}

export const WorkspacePreviewContext = createContext<WorkspacePreviewState>({ preview: null, setPreview: () => {} });

export function useWorkspacePreview() {
  return useContext(WorkspacePreviewContext);
}
