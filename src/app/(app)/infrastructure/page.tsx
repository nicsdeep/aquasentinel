import { ComingSoonPage, comingSoonMetadata } from "@/components/shell/coming-soon";

export const metadata = comingSoonMetadata("infrastructure");
export const instant = false;

export default function Page() {
  return <ComingSoonPage slug="infrastructure" />;
}
