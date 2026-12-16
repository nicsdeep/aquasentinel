import { ComingSoonPage, comingSoonMetadata } from "@/components/shell/coming-soon";

export const metadata = comingSoonMetadata("customers");
export const instant = false;

export default function Page() {
  return <ComingSoonPage slug="customers" />;
}
