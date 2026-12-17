import type { Metadata } from "next";
import { IncidentPage } from "@/components/incidents/incident-page";

export const metadata: Metadata = { title: "Incident details" };

// Rendered only after the browser session loads, so opt out of instant-navigation checks.
export const instant = false;

export default async function AlertPage({ params }: { params: Promise<{ reference: string }> }) {
  const { reference } = await params;
  return <IncidentPage reference={decodeURIComponent(reference)} />;
}
