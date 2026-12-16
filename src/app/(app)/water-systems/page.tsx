import { ComingSoonPage, comingSoonMetadata } from "@/components/shell/coming-soon";

export const metadata = comingSoonMetadata("water-systems");
export const instant = false;

export default function Page() {
  return <ComingSoonPage slug="water-systems" />;
}
