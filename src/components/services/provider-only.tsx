"use client";

import { ShieldCheck } from "lucide-react";
import { useAdminScope } from "@/lib/auth/admin-scope";

/**
 * Customers, meters, bills and payments hold personal and financial records: county oversight never sees them
 * (Unified administration). The database already returns nothing; this says so plainly instead of an empty list.
 */
export function ProviderOnly({ title, children }: { title: string; children: React.ReactNode }) {
  const scope = useAdminScope();
  if (scope.category !== "county") return <>{children}</>;
  return (
    <div className="space-y-4">
      <h1 className="type-h1">{title}</h1>
      <p className="flex items-start gap-3 rounded-2xl border border-line bg-surface p-5 text-sm text-ink-muted">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden />
        County oversight covers water-system status, infrastructure and incidents. Customer, meter and billing records stay
        with the water company or committee that serves the customers.
      </p>
    </div>
  );
}
