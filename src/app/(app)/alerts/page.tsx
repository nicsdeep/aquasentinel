import type { Metadata } from "next";
import { Suspense } from "react";
import { IncidentList } from "@/components/incidents/incident-list";

export const metadata: Metadata = { title: "Alerts & incidents" };

// Rendered only after the browser session loads, so opt out of instant-navigation checks.
export const instant = false;

export default function AlertsPage() {
  return (
    <Suspense fallback={<div className="h-48 animate-pulse rounded-2xl bg-surface-muted" aria-label="Loading" />}>
      <IncidentList />
    </Suspense>
  );
}
