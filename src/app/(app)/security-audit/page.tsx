import { Suspense } from "react";
import { SecurityAudit } from "@/components/admin/security-audit";
import { moduleMetadata } from "@/lib/nav/metadata";

export const metadata = moduleMetadata("security-audit");
// Rendered only after the browser session loads, so opt out of instant-navigation checks.
export const instant = false;

export default function Page() {
  return (
    <Suspense fallback={<div className="h-48 animate-pulse rounded-2xl bg-surface-muted" aria-label="Loading" />}>
      <SecurityAudit />
    </Suspense>
  );
}
