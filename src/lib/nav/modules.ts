import {
  Bell, ChartNoAxesCombined, Droplets, FileText, Gauge, Inbox, LayoutDashboard, ListChecks, Megaphone, MessageCircle, Network,
  NotepadText, ReceiptText, Send, Settings, ShieldCheck, UserRound, Users, Wrench, type LucideIcon,
} from "lucide-react";
import type { Role } from "@/lib/auth/session";

/**
 * The administrator sidebar (owner's mockup, 16 Dec 2026): one registry for every module, its group, route and
 * implementation status. "live" modules link to their working screen; "soon" modules show the one reusable Coming soon
 * page (owner-authorised) until they are built. No fake data, tables or backend for "soon" modules.
 */
export type ModuleStatus = "live" | "soon";

export interface AppModule {
  slug: string;
  href: string;
  label: string;
  icon: LucideIcon;
  status: ModuleStatus;
  /** One honest sentence: what the module will do (shown on its Coming soon page). */
  description: string;
  adminOnly?: boolean;
  /** Site roles that see this module (others don't); the database enforces access either way. */
  roles?: Role[];
  /** Links shown under this item in the sidebar (Settings → Trust & legal; Communications' tabs). */
  children?: Array<{ href: string; label: string; icon: LucideIcon }>;
  /** Children shown only while the module is open (Communications), instead of always (Settings). */
  collapsible?: boolean;
}

/** Communications' internal tabs (owner's mockup), one route each so links and Back work. */
export const COMMUNICATIONS_TABS = [
  { href: "/communications", label: "Inbox", icon: Inbox },
  { href: "/communications/sent", label: "Sent messages", icon: Send },
  { href: "/communications/announcements", label: "Announcements", icon: Megaphone },
  { href: "/communications/delivery", label: "Delivery history", icon: ListChecks },
  { href: "/communications/templates", label: "Message templates", icon: NotepadText },
];

export const NAV_GROUPS: Array<{ label: string; modules: AppModule[] }> = [
  {
    label: "Overview",
    modules: [
      { slug: "dashboard", href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, status: "live", description: "" },
      { slug: "water-systems", href: "/water-systems", label: "Water systems", icon: Droplets, status: "soon",
        description: "See each water system you manage, where it is and how it is doing." },
    ],
  },
  {
    label: "Operations",
    modules: [
      { slug: "infrastructure", href: "/infrastructure", label: "Infrastructure", icon: Network, status: "soon",
        description: "Record intakes, pumps, tanks and pipelines, with their condition and history." },
      { slug: "smart-meters", href: "/smart-meters", label: "Smart meters", icon: Gauge, status: "soon",
        description: "Register water meters, monitor automatic readings and track water consumption." },
      { slug: "alerts", href: "/alerts", label: "Alerts & incidents", icon: Bell, status: "soon",
        description: "Follow every alert and incident from detection to verified recovery. Until then, the most urgent alert and its next step are on the Dashboard." },
      { slug: "maintenance", href: "/maintenance", label: "Maintenance", icon: Wrench, status: "soon",
        description: "Plan routine checks and repairs, assign technicians and keep the maintenance history." },
    ],
  },
  {
    label: "Services",
    modules: [
      { slug: "customers", href: "/customers", label: "Customers", icon: UserRound, status: "soon",
        description: "Register households, farms and community water points, including people who use ordinary phones without internet." },
      { slug: "billing", href: "/billing", label: "Billing & payments", icon: ReceiptText, status: "soon",
        description: "Set tariffs, issue bills and record payments." },
      { slug: "communications", href: "/communications", label: "Communications", icon: MessageCircle, status: "live",
        description: "", roles: ["admin", "operator", "committee"], collapsible: true, children: COMMUNICATIONS_TABS },
      { slug: "reports", href: "/reports", label: "Reports & analytics", icon: ChartNoAxesCombined, status: "soon",
        description: "Reports for the water committee and partners, built from verified records." },
    ],
  },
  {
    label: "Administration",
    modules: [
      { slug: "users", href: "/users", label: "Users", icon: Users, status: "live", description: "", adminOnly: true },
      { slug: "security-audit", href: "/security-audit", label: "Security & audit", icon: ShieldCheck, status: "soon", adminOnly: true,
        description: "Review the record of every important action, sign-in activity and access." },
      { slug: "settings", href: "/settings", label: "Settings", icon: Settings, status: "soon",
        description: "Site, notification and language settings.",
        children: [{ href: "/legal", label: "Trust & legal", icon: FileText }] },
    ],
  },
];

export const ALL_MODULES = NAV_GROUPS.flatMap((g) => g.modules);
export const SOON_MODULES = ALL_MODULES.filter((m) => m.status === "soon");

export function moduleBySlug(slug: string) {
  return ALL_MODULES.find((m) => m.slug === slug);
}

/** True when `pathname` is this module (or one of its sub-pages). */
export function isActive(href: string, pathname: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}
