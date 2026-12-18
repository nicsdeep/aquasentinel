import type { SiteStatus, Tone } from "@/lib/status";

/** What `dashboard_summary` returns (migration dashboards). Every number on the administrator dashboards comes from it. */
export interface DashboardSummary {
  scope: { kind: string; days: 1 | 7 | 30; from: string; personal: boolean; generated_at: string };
  systems: SystemRow[];
  health: { total: number; normal: number; issues: number; offline: number };
  incidents: { active: number; needs_attention: number; warning: number; list: IncidentRow[] };
  maintenance: { in_progress: number; awaiting: number; verifying: number; completed: number };
  supply: { bucket: "hour" | "day"; series: { at: string; m3: number | null; readings: number }[]; total_m3: number };
  latest: LatestRow[];
  storage: { site_id: string; pct_per_hour: number | null; readings: number }[];
  communications: { delivered: number; sent: number; failed: number; replies: number; awaiting_ack: number } | null;
  activity: ActivityRow[];
  repeated: { site_id: string; rule_id: string; title: string; times: number; last_at: string; reference: string }[];
  platform: {
    users: number;
    audit: ActivityRow[];
    organisations: { kind: "county" | "company" | "committee"; total: number; with_systems: number }[];
  } | null;
}
export interface SystemRow {
  site_id: string;
  name: string;
  location: string;
  status: SiteStatus;
  active_incidents: number;
  last_reading_at: string | null;
  is_simulated: boolean;
  latitude: number | null;
  longitude: number | null;
  location_source: string | null;
}
export interface IncidentRow {
  id: string;
  reference: string;
  title: string;
  status: "open" | "acknowledged" | "assigned" | "recovered";
  severity: "warning" | "needs_attention";
  site_id: string;
  site_name: string;
  detected_at: string;
  assigned_at: string | null;
  assignee: string | null;
  condition: string | null;
  metric: string | null;
}
export interface LatestRow {
  site_id: string;
  metric: "pump_running" | "flow_rate" | "tank_level" | "battery_voltage" | "solar_power";
  value: number;
  unit: string;
  measured_at: string;
  source: string;
}
export interface ActivityRow {
  id: string;
  occurred_at: string;
  action: string;
  entity: string;
  entity_id: string | null;
  site_id?: string | null;
  details: Record<string, unknown>;
  actor: string | null;
}

export type Range = "24h" | "7d" | "30d";
export const RANGES: { key: Range; label: string; days: 1 | 7 | 30 }[] = [
  { key: "24h", label: "Last 24 hours", days: 1 },
  { key: "7d", label: "Last 7 days", days: 7 },
  { key: "30d", label: "Last 30 days", days: 30 },
];
export function parseRange(value: string | null | undefined, fallback: Range = "7d"): Range {
  return RANGES.some((r) => r.key === value) ? (value as Range) : fallback;
}

const STALE_MS = 15 * 60 * 1000;
const PUMP_CONDITIONS = new Set(["pump_on_no_flow", "pump_on_low_flow"]);

export interface ChainStage {
  key: "source" | "pumping" | "storage" | "distribution" | "metering";
  label: string;
  state: string;
  tone: Tone | "none";
  href?: string;
}

/**
 * The water journey for one system (source → pumping → storage → distribution → metering), from readings and open
 * incidents only. Where nothing measures a stage it says so ("Not monitored", "Not set up"); it never guesses.
 */
export function healthChain(latest: LatestRow[], incidents: IncidentRow[], now: number): ChainStage[] {
  const fresh = (m: LatestRow["metric"]) => {
    const r = latest.find((x) => x.metric === m);
    return r && now - Date.parse(r.measured_at) < STALE_MS ? r : undefined;
  };
  const pump = fresh("pump_running");
  const flow = fresh("flow_rate");
  const tank = fresh("tank_level");
  const pumpFault = incidents.some((i) => i.condition && PUMP_CONDITIONS.has(i.condition));
  const tankAlert = incidents.some((i) => i.metric === "tank_level");

  const sourceLow = incidents.some((i) => i.metric === "source_level");
  const source: ChainStage = sourceLow
    ? { key: "source", label: "Source", state: "Too low", tone: "crit", href: "/alerts" }
    : flow && flow.value > 0
    ? { key: "source", label: "Source", state: "Available", tone: "ok" }
    : { key: "source", label: "Source", state: "Not monitored", tone: "none" };
  let pumping: ChainStage;
  if (pumpFault) pumping = { key: "pumping", label: "Pumping", state: "Fault", tone: "crit", href: "/alerts" };
  else if (!pump) pumping = { key: "pumping", label: "Pumping", state: "No recent data", tone: "off" };
  else if (pump.value >= 1) pumping = { key: "pumping", label: "Pumping", state: "Running", tone: "ok" };
  else pumping = { key: "pumping", label: "Pumping", state: "Off", tone: "info" };
  let storage: ChainStage;
  if (!tank) storage = { key: "storage", label: "Storage", state: "No recent data", tone: "off" };
  else {
    const pct = Math.round(tank.value);
    storage = { key: "storage", label: "Storage", state: `${pct}% full`, tone: pct < 20 || tankAlert ? "crit" : pct < 40 ? "warn" : "ok" };
  }
  return [
    source,
    pumping,
    storage,
    { key: "distribution", label: "Distribution", state: "Not monitored", tone: "none" },
    { key: "metering", label: "Metering", state: "Not set up", tone: "none", href: "/smart-meters" },
  ];
}

/**
 * Estimated supply from storage: at the last 24 hours' net rate of change, hours until the level reaches `floor`.
 * Null when there is not enough data or storage is not falling. Deterministic (no AI).
 */
export function hoursUntil(levelPct: number, pctPerHour: number | null, readings: number, floor = 0): number | null {
  if (pctPerHour == null || readings < 12 || pctPerHour >= -0.05 || levelPct <= floor) return null;
  return (levelPct - floor) / -pctPerHour;
}

export function formatDuration(hours: number): string {
  if (hours < 1) return "under an hour";
  if (hours < 36) return `about ${Math.round(hours)} ${Math.round(hours) === 1 ? "hour" : "hours"}`;
  const days = Math.round(hours / 24);
  return `about ${days} ${days === 1 ? "day" : "days"}`;
}

export interface Insight {
  id: string;
  tone: Tone;
  title: string;
  evidence: string;
  href: string;
  siteId?: string;
}

/**
 * Evidence-based insights (deterministic rules over recorded readings and incidents; labelled "Insights", not AI).
 * Each one says what it is based on and links to the records behind it.
 */
export function insights(s: DashboardSummary, now: number): Insight[] {
  const out: Insight[] = [];
  for (const st of s.storage) {
    const level = s.latest.find((l) => l.site_id === st.site_id && l.metric === "tank_level");
    if (!level || now - Date.parse(level.measured_at) > STALE_MS) continue;
    const h = hoursUntil(level.value, st.pct_per_hour, st.readings, 30);
    const site = s.systems.find((x) => x.site_id === st.site_id);
    if (h != null && h <= 72) {
      out.push({
        id: `storage-${st.site_id}`,
        tone: h <= 24 ? "crit" : "warn",
        title: `Storage may drop below 30% in ${formatDuration(h)}`,
        evidence: `${site?.name ?? "Water system"}: ${Math.round(level.value)}% now, falling ${Math.abs(st.pct_per_hour ?? 0).toFixed(1)}% an hour over the last 24 hours (${st.readings} readings).`,
        href: "/dashboard",
        siteId: st.site_id,
      });
    }
  }
  for (const r of s.repeated) {
    const site = s.systems.find((x) => x.site_id === r.site_id);
    out.push({
      id: `repeat-${r.site_id}-${r.rule_id}`,
      tone: "warn",
      title: `"${r.title}" happened ${r.times} times`,
      evidence: `${site?.name ?? "Water system"}, in the selected period. Latest ${r.reference}. A repeated fault may need a lasting repair.`,
      href: "/alerts",
      siteId: r.site_id,
    });
  }
  for (const sys of s.systems.filter((x) => x.status === "offline")) {
    out.push({
      id: `offline-${sys.site_id}`,
      tone: "off",
      title: `${sys.name} is not reporting`,
      evidence: sys.last_reading_at ? `Last reading ${new Date(sys.last_reading_at).toUTCString()}.` : "No readings have been received yet.",
      href: "/dashboard",
      siteId: sys.site_id,
    });
  }
  return out;
}

/** Plain words for audit and activity actions. */
export function activityLabel(action: string): string {
  const map: Record<string, string> = {
    detected: "Problem detected",
    incident_detected: "Problem detected",
    incident_closed: "Incident closed",
    notified: "Team notified",
    reported: "Problem reported",
    additional_report: "Further report received",
    acknowledged: "Alert acknowledged",
    assigned: "Technician assigned",
    work_recorded: "Repair recorded",
    recovered: "Flow restored",
    recurred: "Fault came back",
    closed: "Incident closed",
    close_requested: "Closure requested",
    routine_check: "Routine check recorded",
    demonstration_input: "Demonstration input",
    demo_history_generated: "Demonstration history generated",
    member_added: "User added",
    member_role_changed: "Role updated",
    profile_updated: "Profile updated",
    account_status_changed: "Account status changed",
    user_deleted: "User deleted",
    contact_changed: "Contact details changed",
    phone_verified: "Phone number verified",
    platform_admin_granted: "Super administrator confirmed",
    organisation_added: "Organisation added",
    organisation_updated: "Organisation updated",
    organisation_site_linked: "Water system linked",
    organisation_site_unlinked: "Water system unlinked",
    organisation_admin_added: "Administrator added",
    organisation_admin_removed: "Administrator removed",
    view_as_started: "View as started",
    view_as_ended: "View as ended",
    site_location_set: "Location recorded",
    control_requested: "Pump request sent to the controller",
    control_confirmed: "Controller confirmed the pump request",
    control_expired: "Pump request not confirmed",
    evidence_added: "Photo added",
    contact_added: "Community contact added",
    contact_updated: "Community contact updated",
    opted_out: "Contact stopped messages",
    template_updated: "Message template updated",
    sms_retry: "SMS sent again",
    sms_delivery_report: "SMS delivery report",
    announcement_sent: "Announcement sent",
    invitation_sent: "Invitation sent",
    invitation_failed: "Invitation failed",
    readings_rejected: "Readings rejected",
    asset_added: "Asset added",
    asset_updated: "Asset updated",
    maintenance_planned: "Maintenance planned",
    maintenance_updated: "Maintenance updated",
    maintenance_started: "Maintenance started",
    maintenance_completed: "Maintenance completed",
    maintenance_cancelled: "Maintenance cancelled",
    customer_added: "Customer added",
    customer_updated: "Customer updated",
    meter_read: "Meter reading recorded",
    tariff_set: "Tariff changed",
    bills_generated: "Bills issued",
    payment_requested: "Payment requested",
    payment_confirmed: "Payment confirmed",
    alert_rule_updated: "Alert threshold changed",
  };
  return map[action] ?? action.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

/** Where an activity row leads (the screen of the record it is about). */
export function activityHref(row: ActivityRow): string {
  if (row.entity === "incident") return row.entity_id ? `/alerts/${row.entity_id}` : "/alerts";
  if (row.entity === "organisation") return "/organisations";
  if (row.entity === "profile") return "/users";
  if (row.entity === "community_contacts") return "/communications/announcements";
  if (row.entity === "notification_templates") return "/communications/templates";
  if (row.entity === "sms_messages") return "/communications/delivery";
  if (row.entity === "asset") return "/infrastructure";
  if (row.entity === "maintenance_task") return "/maintenance";
  if (row.entity === "customer") return "/customers";
  if (row.entity === "meter") return "/smart-meters";
  if (row.entity === "bill" || row.entity === "payment" || row.entity === "billing" || row.entity === "tariff") return "/billing";
  if (row.entity === "alert_rule") return "/settings";
  return "/security-audit";
}
