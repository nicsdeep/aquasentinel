import { Suspense } from "react";
import { SmartMeters } from "@/components/services/smart-meters";
import { ProviderOnly } from "@/components/services/provider-only";
import { moduleMetadata } from "@/lib/nav/metadata";

export const metadata = moduleMetadata("smart-meters");
// Rendered only after the browser session loads, so opt out of instant-navigation checks.
export const instant = false;

export default function Page() {
  return (
    <Suspense fallback={<div className="h-48 animate-pulse rounded-2xl bg-surface-muted" aria-label="Loading" />}>
      <ProviderOnly title="Smart meters"><SmartMeters /></ProviderOnly>
    </Suspense>
  );
}
