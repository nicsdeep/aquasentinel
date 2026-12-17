import {
  Bell, Building2, ChartNoAxesCombined, Droplets, FileText, Gauge, Inbox, LayoutDashboard, ListChecks, Megaphone, MessageCircle, Network,
  NotepadText, ReceiptText, Send, Settings, ShieldCheck, TriangleAlert, UserRound, Users, Wrench, type LucideIcon,
} from "lucide-react";
import type { Role } from "@/lib/auth/session";
import type { AdminCategory } from "@/lib/auth/admin-scope";

/** Organisation administrator categories (County, Water company, Water committee). */
export type OrgCategory = Exclude<AdminCategory, "super">;
const ALL_ORGS: OrgCategory[] = ["county", "company", "committee"];
/** Service-delivery modules hold customers' personal data: never for county oversight (Unified administration). */
const PROVIDERS: OrgCategory[] = ["company", "committee"];

/**
 * The administrator sidebar (owner's mockup, 16 Dec 2026): one registry for every module, its group, route and
 * description. Every module is built (18 Dec 2026); a module is added here only once its screen works.
 */
export interface AppModule {
  slug: string;
  href: string;
  label: string;
  icon: LucideIcon;
  /** One honest sentence: what the module does. */
  description: string;
  /** Super administrator only. */
  adminOnly?: boolean;
  /**
   * Organisation administrators who see this module (defaults to all three unless adminOnly). The database decides
   * what they can read; this only keeps modules they cannot use out of their sidebar.
   */
  orgs?: OrgCategory[];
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
      { slug: "dashboard", href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, description: "" },
      { slug: "water-systems", href: "/water-systems", label: "Water systems", icon: Droplets,
        description: "See each water system you manage, where it is and how it is doing." },
    ],
  },
  {
    label: "Operations",
    modules: [
      { slug: "infrastructure", href: "/infrastructure", label: "Infrastructure", icon: Network,
        description: "Record intakes, pumps, tanks and pipelines, with their condition and history." },
      { slug: "smart-meters", href: "/smart-meters", label: "Smart meters", icon: Gauge, orgs: PROVIDERS,
        description: "Register water meters, monitor automatic readings and track water consumption." },
      { slug: "alerts", href: "/alerts", label: "Alerts & incidents", icon: Bell, description: "" },
      { slug: "maintenance", href: "/maintenance", label: "Maintenance", icon: Wrench,
        description: "Plan routine checks and repairs, assign technicians and keep the maintenance history." },
    ],
  },
  {
    label: "Services",
    modules: [
      { slug: "customers", href: "/customers", label: "Customers", icon: UserRound, orgs: PROVIDERS,
        description: "Register households, farms and community water points, including people who use ordinary phones without internet." },
      { slug: "billing", href: "/billing", label: "Billing & payments", icon: ReceiptText, orgs: PROVIDERS,
        description: "Set tariffs, issue bills and record payments." },
      { slug: "communications", href: "/communications", label: "Communications", icon: MessageCircle,
        description: "", roles: ["admin", "operator", "committee"], orgs: [], collapsible: true, children: COMMUNICATIONS_TABS },
      { slug: "reports", href: "/reports", label: "Reports & analytics", icon: ChartNoAxesCombined,
        description: "Reports for the water committee and partners, built from verified records." },
    ],
  },
  {
    label: "Administration",
    modules: [
      { slug: "users", href: "/users", label: "Users", icon: Users, description: "", adminOnly: true },
      { slug: "organisations", href: "/organisations", label: "Organisations", icon: Building2, description: "", adminOnly: true },
      { slug: "security-audit", href: "/security-audit", label: "Security & audit", icon: ShieldCheck, adminOnly: true,
        description: "Review the record of every important action, sign-in activity and access." },
      { slug: "settings", href: "/settings", label: "Settings", icon: Settings,
        description: "Site, notification and language settings.",
        children: [{ href: "/legal", label: "Trust & legal", icon: FileText }] },
    ],
  },
];

export const ALL_MODULES = NAV_GROUPS.flatMap((g) => g.modules);

export function moduleBySlug(slug: string) {
  return ALL_MODULES.find((m) => m.slug === slug);
}

/**
 * Who sees a module in the sidebar: the Super administrator sees everything; organisation administrators see the
 * modules for their category; everyone else follows their site role. Pure and unit-tested; the database still enforces
 * access on every read and write.
 */
export function visibleModule(m: AppModule, who: { category: AdminCategory | null; role?: Role | null; customer?: boolean }) {
  if (who.category === "super") return true;
  // A farmer (Farmer role, or a customer's own account) without an administrator category: their dashboard only; the
  // farmer's sections are reached from FARMER_NAV.
  if (!who.category && (who.role === "farmer" || (who.customer && !who.role))) return m.slug === "dashboard";
  if (m.adminOnly) return false;
  const byRole = !m.roles || (!!who.role && m.roles.includes(who.role));
  // An organisation administrator who is also a member of a water system keeps that role's modules.
  return who.category ? (m.orgs ?? ALL_ORGS).includes(who.category) || (!!who.role && byRole) : byRole;
}

/**
 * A farmer's sidebar (owner's mockup, 18 Dec 2026): their dashboard and its sections, so every entry opens real content
 * on the one farmer page (no separate, empty pages).
 */
export const FARMER_NAV: { label: string; href: string; icon: LucideIcon }[] = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "My water system", href: "/dashboard#my-water-system", icon: Droplets },
  { label: "Alerts & incidents", href: "/dashboard#alerts", icon: TriangleAlert },
  { label: "Water usage", href: "/dashboard#water-usage", icon: ChartNoAxesCombined },
  { label: "Reports", href: "/dashboard#reports", icon: FileText },
  { label: "Messages (SMS)", href: "/dashboard#messages", icon: MessageCircle },
];

/** True when `pathname` is this module (or one of its sub-pages). */
export function isActive(href: string, pathname: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}
