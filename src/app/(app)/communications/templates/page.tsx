import type { Metadata } from "next";
import { CommunicationsScreen } from "@/components/comms/communications-screen";

export const metadata: Metadata = { title: "Communications · Message templates" };

// Rendered only after the browser session loads (site managers only), so opt out of instant-navigation checks.
export const instant = false;

export default function Page() {
  return <CommunicationsScreen tab="templates" />;
}
