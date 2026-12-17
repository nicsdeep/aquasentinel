import { Suspense } from "react";
import { WaterSystems } from "@/components/ops/water-systems";
import { moduleMetadata } from "@/lib/nav/metadata";

export const metadata = moduleMetadata("water-systems");
// Rendered only after the browser session loads, so opt out of instant-navigation checks.
export const instant = false;

export default function Page() {
  return (
    <Suspense fallback={<div className="h-48 animate-pulse rounded-2xl bg-surface-muted" aria-label="Loading" />}>
      <WaterSystems />
    </Suspense>
  );
}
