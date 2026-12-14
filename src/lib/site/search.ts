/**
 * Public site search: a small built-in index of public pages and their sections. It runs in the browser with no
 * outside service, no request and nothing stored. Section links use the ids that `Block` derives from its title.
 */
export interface SiteSearchEntry {
  label: string;
  /** Page the entry belongs to (shown under the label). */
  page: string;
  href: string;
  /** Extra words people may search for. */
  keywords?: string;
}

/** Stable anchor id for a section title, e.g. "How it would work" → "how-it-would-work". */
export const sectionId = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const section = (page: string, path: string, title: string, keywords?: string): SiteSearchEntry => ({
  label: title,
  page,
  href: `${path}#${sectionId(title)}`,
  keywords,
});

export const SITE_SEARCH_INDEX: SiteSearchEntry[] = [
  { label: "Home", page: "AquaSentinel", href: "/", keywords: "start river athi monitor respond maintain improve" },
  { label: "One connected platform", page: "Home", href: "/#ecosystem", keywords: "ecosystem source consumer pumping storage distribution smart metering billing customers households farms" },
  { label: "The Problem", page: "Page", href: "/challenge", keywords: "challenge water access infrastructure maintenance governance scarcity ngomano" },
  { label: "Our Approach", page: "Page", href: "/approach", keywords: "how it works detect alert respond record solution" },
  section("Our Approach", "/approach", "How it would work", "detect alert respond record steps"),
  section("Our Approach", "/approach", "What it would not do", "pump control emergency limits"),
  section("Our Approach", "/approach", "Built for ordinary phones", "sms text message kiswahili feature phone reply"),
  section("Our Approach", "/approach", "See it working", "demo simulation"),
  { label: "Pilot in Ngomano", page: "Page", href: "/pilot", keywords: "pilot makueni install train measure hand over" },
  section("Pilot in Ngomano", "/pilot", "Proposed activities", "install train measure hand over"),
  section("Pilot in Ngomano", "/pilot", "How it would be evaluated", "evaluation response time downtime baseline"),
  section("Pilot in Ngomano", "/pilot", "Limitations, stated plainly", "limits risks"),
  section("Pilot in Ngomano", "/pilot", "Budget", "cost money funding"),
  { label: "Who We Are", page: "Page", href: "/about", keywords: "about team background owner" },
  section("Who We Are", "/about", "Background", "about history"),
  section("Who We Are", "/about", "Responsible development", "ethics data honesty"),
  { label: "Contact", page: "Page", href: "/contact", keywords: "email talk reach" },
  section("Contact", "/contact", "Email", "info address write"),
  section("Contact", "/contact", "Privacy and data requests", "personal data access delete correct"),
  section("Contact", "/contact", "Security concerns", "vulnerability report"),
  { label: "Live water-flow simulation", page: "Simulation", href: "/demo/water-flow", keywords: "demo pump tank meter digital twin interactive" },
  { label: "The monitoring unit's parts", page: "Simulation", href: "/demo/water-flow#unit-parts-title", keywords: "hardware sensor esp32 ultrasonic float meter relay gsm lora devices" },
  { label: "Technician view", page: "Simulation", href: "/demo/technician", keywords: "controls faults demo" },
  { label: "Community view", page: "Simulation", href: "/demo/community", keywords: "alerts tank demo" },
  { label: "Demo PPT", page: "Page", href: "/demoppt", keywords: "presentation slides powerpoint deck" },
  { label: "Trust & legal", page: "Policies", href: "/legal", keywords: "policies legal kiswahili" },
  { label: "Privacy Notice", page: "Policies", href: "/privacy", keywords: "personal data rights" },
  { label: "Terms of Use", page: "Policies", href: "/terms", keywords: "conditions rules" },
  { label: "Cookies", page: "Policies", href: "/cookies", keywords: "storage browser" },
  { label: "Security", page: "Policies", href: "/security", keywords: "protection safety" },
  { label: "Sign in", page: "Team", href: "/sign-in", keywords: "login account dashboard operator technician" },
];

/** Shown before anything is typed. */
export const SITE_SEARCH_SUGGESTIONS = ["/challenge", "/approach", "/demo/water-flow", "/pilot"].map(
  (href) => SITE_SEARCH_INDEX.find((e) => e.href === href)!,
);

/** Every typed word must match; entries whose label starts with the query come first. */
export function searchSite(query: string, limit = 8): SiteSearchEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const words = q.split(/\s+/);
  return SITE_SEARCH_INDEX.map((e, i) => {
    const label = e.label.toLowerCase();
    const text = `${label} ${e.page.toLowerCase()} ${e.keywords ?? ""}`;
    if (!words.every((w) => text.includes(w))) return null;
    const rank = label.startsWith(q) ? 0 : words.every((w) => label.includes(w)) ? 1 : 2;
    return { e, rank, i };
  })
    .filter((r): r is { e: SiteSearchEntry; rank: number; i: number } => r !== null)
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .slice(0, limit)
    .map((r) => r.e);
}
