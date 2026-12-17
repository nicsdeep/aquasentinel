"use client";

import { Suspense } from "react";
import { ChevronLeft } from "lucide-react";
import { FarmerHome } from "@/components/farmer/farmer-home";
import { OperatorHome } from "@/components/operator-home/operator-home";
import { useAdminScope } from "@/lib/auth/admin-scope";
import { useSession } from "@/lib/auth/session";
import { isOrgWorkspace, useWorkspacePreview } from "@/lib/auth/workspace-preview";
import { AdminDashboard } from "./admin-dashboard";
import { dashboardVariant } from "./variant";
import { LoadingGrid } from "./sections";

/**
 * One dashboard route for everyone (Unified administration, 17 Dec 2026). The perspective decides the layout:
 * administrators see their scope; a water system in focus shows that system; site administrators and committee
 * members see their system's dashboard; operators and technicians keep Operator Home.
 */
export function Dashboard() {
  const scope = useAdminScope();
  const session = useSession();
  const { preview, previewCustomer } = useWorkspacePreview();
  // A farmer's or household's own account, and View as Farmer / customer: their own water dashboard.
  if (preview === "customer") return <FarmerHome target={previewCustomer} preview />;
  // A farmer: the Farmer role only (no other site role), or a customer's own account with no site role.
  const farmerOnly = session.status === "signed_in" && (session.memberships.length > 0
    ? session.memberships.every((m) => m.role === "farmer") : !!session.customer);
  if (!preview && !scope.category && farmerOnly) {
    return <FarmerHome target={null} preview={false} />;
  }
  const role = session.status === "signed_in" ? (session.memberships.find((m) => m.siteId === scope.siteId)?.role ?? null) : null;
  const variant = dashboardVariant({
    perspective: scope.perspective,
    category: scope.category,
    role,
    servicePreview: !!preview && preview !== "admin" && !isOrgWorkspace(preview),
  });
  if (variant === "operator") return <OperatorHome />;
  return (
    <>
      {variant === "system" && (
        // Back to the administrator's whole scope (the scope chip does the same).
        <div className="mx-auto mb-2 max-w-[88rem]">
          <button type="button" onClick={() => scope.focusSite(null)}
            className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent hover:underline">
            <ChevronLeft className="size-4" aria-hidden /> {scope.category === "super" ? "Platform overview" : (scope.org?.name ?? "Overview")}
          </button>
        </div>
      )}
      {/* The period is read from the URL; a new scope or system starts a fresh dashboard (no earlier scope's data). */}
      <Suspense fallback={<LoadingGrid />}>
        <AdminDashboard key={`${variant}-${scope.org?.id ?? "platform"}-${scope.siteId ?? ""}`} variant={variant} />
      </Suspense>
    </>
  );
}
