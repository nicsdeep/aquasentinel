import { ComingSoonPage, comingSoonMetadata } from "@/components/shell/coming-soon";

export const metadata = comingSoonMetadata("smart-meters");
export const instant = false;

export default function Page() {
  return <ComingSoonPage slug="smart-meters" />;
}
