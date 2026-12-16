import { ComingSoonPage, comingSoonMetadata } from "@/components/shell/coming-soon";

export const metadata = comingSoonMetadata("security-audit");
export const instant = false;

export default function Page() {
  return <ComingSoonPage slug="security-audit" />;
}
