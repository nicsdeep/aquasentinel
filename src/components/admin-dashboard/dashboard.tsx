"use client";

import { ChevronLeft } from "lucide-react";
import { OperatorHome } from "@/components/operator-home/operator-home";
import { useAdminScope } from "@/lib/auth/admin-scope";
import { AdminDashboard } from "./admin-dashboard";

/**
 * One dashboard route for everyone (Unified administration, 17 Dec 2026): administrators see their scope; a water
 * system in focus, and people who work on one water system, see that system (Operator Home).
 */
export function Dashboard() {
  const { perspective, category, org, focusSite } = useAdminScope();
  if (perspective === "site") {
    return (
      <>
        {category && (
          // Back to the administrator's whole scope (the scope chip does the same on laptops).
          <div className="mx-auto mb-2 max-w-4xl">
            <button type="button" onClick={() => focusSite(null)}
              className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent hover:underline">
              <ChevronLeft className="size-4" aria-hidden /> {category === "super" ? "Platform overview" : (org?.name ?? "Overview")}
            </button>
          </div>
        )}
        <OperatorHome />
      </>
    );
  }
  // A new scope (View as, or another organisation) starts a fresh dashboard: no data from the previous scope is shown.
  return <AdminDashboard key={`${category}-${org?.id ?? "platform"}`} />;
}
