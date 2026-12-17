import { Suspense } from "react";
import { Maintenance } from "@/components/ops/maintenance";
import { moduleMetadata } from "@/lib/nav/metadata";

export const metadata = moduleMetadata("maintenance");
// Rendered only after the browser session loads, so opt out of instant-navigation checks.
export const instant = false;

export default function Page() {
  return (
    <Suspense fallback={<div className="h-48 animate-pulse rounded-2xl bg-surface-muted" aria-label="Loading" />}>
      <Maintenance />
    </Suspense>
  );
}
