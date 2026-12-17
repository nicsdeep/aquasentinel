import type { AdminCategory, Perspective } from "@/lib/auth/admin-scope";
import type { Role } from "@/lib/auth/session";

/**
 * The perspectives of the one dashboard (owner's mockups, 17 Dec 2026): super (console), county (oversight), company,
 * committee, system (one water system in an administrator's focus) and site (a site administrator's own system).
 */
export type DashboardVariant = "super" | "county" | "company" | "committee" | "system" | "site";

/**
 * Which layout of the one dashboard a person sees. Pure and unit-tested.
 * - an administrator category without a focused system: that category's perspective;
 * - a water system in an administrator's focus: "System overview";
 * - a site administrator or committee member on their own system: the system "Dashboard";
 * - operators, technicians, and service previews (Operator, Technician, Customer, Community): Operator Home.
 */
export function dashboardVariant(input: {
  perspective: Perspective;
  category: AdminCategory | null;
  role: Role | null;
  servicePreview: boolean;
}): DashboardVariant | "operator" {
  if (input.servicePreview) return "operator";
  if (input.perspective !== "site") return input.perspective;
  if (input.category) return "system";
  return input.role === "admin" || input.role === "committee" ? "site" : "operator";
}
