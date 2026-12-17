import { Suspense } from "react";
import { Infrastructure } from "@/components/ops/infrastructure";
import { moduleMetadata } from "@/lib/nav/metadata";

export const metadata = moduleMetadata("infrastructure");
// Rendered only after the browser session loads, so opt out of instant-navigation checks.
export const instant = false;

export default function Page() {
  return (
    <Suspense fallback={<div className="h-48 animate-pulse rounded-2xl bg-surface-muted" aria-label="Loading" />}>
      <Infrastructure />
    </Suspense>
  );
}
