import { ComingSoonPage, comingSoonMetadata } from "@/components/shell/coming-soon";

export const metadata = comingSoonMetadata("alerts");
export const instant = false;

export default function Page() {
  return <ComingSoonPage slug="alerts" />;
}
