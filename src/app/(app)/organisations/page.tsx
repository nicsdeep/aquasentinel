import type { Metadata } from "next";
import { OrganisationsScreen } from "@/components/admin/organisations-screen";

export const metadata: Metadata = { title: "Organisations" };

// Rendered only after the browser session loads (Super administrator only), so opt out of instant-navigation checks.
export const instant = false;

export default function OrganisationsPage() {
  return <OrganisationsScreen />;
}
