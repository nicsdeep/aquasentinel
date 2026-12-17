import type { Tone } from "@/lib/status";
import type { Evidence, IncidentStatus, Outcome, Severity } from "@/lib/data/types";

export const STATUS_LABEL: Record<IncidentStatus, string> = {
  open: "New",
  acknowledged: "Acknowledged",
  assigned: "Technician assigned",
  recovered: "Recovery verified",
  closed: "Closed",
};

export const STATUS_TONE: Record<IncidentStatus, Tone> = {
  open: "crit",
  acknowledged: "warn",
  assigned: "info",
  recovered: "ok",
  closed: "off",
};

export const SEVERITY: Record<Severity, { label: string; tone: Tone }> = {
  needs_attention: { label: "Needs attention", tone: "crit" },
  warning: { label: "Warning", tone: "warn" },
};

export const OUTCOME_LABEL: Record<Outcome, string> = {
  fault_repaired: "Fault repaired",
  false_alarm: "False alarm",
  no_action_needed: "No action needed",
};

/** The 8-step loop from PROJECT_RULES §7, as shown on the incident page. */
export const LIFECYCLE: { status: IncidentStatus; label: string }[] = [
  { status: "open", label: "Raised" },
  { status: "acknowledged", label: "Acknowledged" },
  { status: "assigned", label: "Assigned" },
  { status: "recovered", label: "Recovered" },
  { status: "closed", label: "Closed" },
];

export function timelineLabel(action: string, details: Record<string, unknown>): string {
  switch (action) {
    case "detected": return "Fault detected by rule";
    case "reported": return `Reported by ${String(details.reported_by ?? "a team member")}${details.note ? `: “${String(details.note)}”` : ""}`;
    case "additional_report": return `Also reported by ${String(details.reported_by ?? "a team member")}${details.note ? `: “${String(details.note)}”` : ""}`;
    case "notified": return "Alert sent to dashboard and SMS";
    case "acknowledged": return "Acknowledged";
    case "assigned": return `Assigned to ${String(details.technician ?? "technician")}`;
    case "work_recorded": return `Work recorded: ${String(details.diagnosis ?? "")}`;
    case "recovery_verified":
      return details.method === "manual" ? "Recovery verified by technician" : "Recovery verified from readings";
    case "recurred": return "Fault came back; alerted again";
    case "reply_received": return `Reply${details.from ? ` from ${String(details.from)}` : ""}: “${String(details.text ?? "")}”`;
    case "close_requested": return "Closure requested by SMS (awaiting YES)";
    case "control_requested": return `${details.action === "start_pump" ? "Pump start" : "Pump stop"} requested${details.origin === "protective" ? " automatically (protective)" : ""}`;
    case "control_confirmed": return `Local controller confirmed: pump ${details.action === "start_pump" ? "started" : "stopped"}${details.controller === "simulated" ? " (simulated controller)" : ""}`;
    case "control_expired": return "No confirmation from a local controller";
    case "evidence_added": return `Photo added${details.caption ? `: “${String(details.caption)}”` : ""}`;
    case "closed": return `Closed: ${OUTCOME_LABEL[details.outcome as Outcome] ?? "closed"}`;
    default: return action.replaceAll("_", " ");
  }
}

/** Database result codes → plain language (shown in toasts). */
export function resultMessage(code: string): string {
  const map: Record<string, string> = {
    ok: "Done.",
    not_found: "This incident no longer exists.",
    not_authorised: "Your role cannot do this.",
    not_a_technician: "Choose a technician.",
    not_assigned_to_you: "Only the assigned technician can record this work.",
    recovery_not_verified: "Recovery must be verified first: flow restored in the readings, or a technician's check.",
    reason_required: "Please give a reason.",
    diagnosis_required: "Please describe what was found.",
    note_required: "Please describe how recovery was checked.",
    invalid_cost: "Cost cannot be negative.",
    already_closed: "This incident is already closed.",
    reauth_required: "Confirm it's you with a new code first.",
    unsafe_leak_suspected: "The pump cannot be restarted while a leak is suspected. Record the repair first.",
    already_requested: "A request is already waiting for the local controller.",
    already_off: "The pump is already off.",
    already_running: "The pump is already running.",
    invalid_path: "The photo could not be stored. Try again.",
    not_uploaded: "The photo did not finish uploading. Try again.",
    caption_too_long: "Keep the caption under 120 characters.",
  };
  if (code.startsWith("already_")) return map[code] ?? `Already ${code.replace("already_", "").replaceAll("_", " ")}.`;
  return map[code] ?? `Could not complete the action (${code}).`;
}

/** Plain-language evidence ("Pump running but no flow: 0.1 m³/h for 10 min."). Mirrors the SMS wording. */
export function evidenceText(e: Evidence): string {
  const v = e.value != null ? `${e.value} ${e.unit ?? ""}`.trim() : "";
  switch (e.kind) {
    case "pump_on_no_flow": return `Pump running but no flow: ${v} for ${e.minutes} min.`;
    case "pump_on_low_flow": return `Pump running with reduced flow: ${v} for ${e.minutes} min.`;
    case "flow_imbalance": return `Water pumped in but not reaching storage: up to ${v} for ${e.minutes} min.`;
    case "below": return `Below the safe level: ${v} for ${e.minutes} min.`;
    case "below_in_daylight": return `Low solar output in daylight: ${v} for ${e.minutes} min.`;
    case "no_data": return `No data from the monitoring unit for ${e.minutes} min.`;
    case "manual": return [`Reported by ${e.reported_by ?? "a team member"}.`, e.note ?? ""].join(" ").trim();
    default: return "";
  }
}

// ---- Incident page (17 Dec 2026): one read, incident_detail(reference), shaped here ---------------------------------

export interface IncidentControl {
  id: string;
  action: "stop_pump" | "start_pump";
  origin: "protective" | "manual" | "automatic" | "sms";
  channel: string;
  status: "awaiting_controller" | "confirmed" | "rejected" | "expired";
  controller: "simulated" | "field";
  reason: string | null;
  requested_at: string;
  confirmed_at: string | null;
  result_note: string | null;
  requested_by: string | null;
}
export interface IncidentPhoto { id: string; path: string; caption: string | null; created_at: string; by: string | null }
export interface IncidentEvent { at: string; action: string; channel: "web" | "sms" | "system" | "device"; details: Record<string, unknown>; actor: string | null }
export interface IncidentPageData {
  error?: "not_found" | "not_authorised";
  access: string;
  personal: boolean;
  role: "operator" | "technician" | "committee" | "admin" | null;
  incident: {
    id: string; reference: string; title: string; severity: Severity; status: IncidentStatus; evidence: Evidence;
    detected_at: string; acknowledged_at: string | null; assigned_at: string | null; recovered_at: string | null;
    recovery_method: "telemetry" | "manual" | null; closed_at: string | null; outcome: Outcome | null;
    diagnosis: string | null; diagnosis_status: "suspected" | "confirmed" | null; action_taken: string | null;
    repair_cost_kes: number | null; close_reason: string | null; is_simulated: boolean;
    assigned_to: string | null; assignee: string | null;
  };
  rule: { condition: string | null; metric: string | null; threshold: number | null; sustain_minutes: number | null;
    suspected_cause: string | null; recommended_action: string | null; explanation: string | null };
  asset: { id: string; kind: string; name: string } | null;
  site: { id: string; name: string; location: string; timezone: string; is_simulated: boolean;
    latitude: number | null; longitude: number | null; location_source: string | null };
  assets: { id: string; kind: string; name: string }[];
  series: { at: string; metric: string; value: number }[];
  latest: { metric: string; value: number; unit: string; measured_at: string; source: string }[];
  baseline: Record<string, number> | null;
  water_loss_litres: number | null;
  controls: IncidentControl[];
  evidence: IncidentPhoto[];
  notifications: { people: number; contacts: number; read: number; acknowledged: number; first_at: string | null;
    sms: { delivered: number; sent: number; queued: number; failed: number } } | null;
  timeline: IncidentEvent[];
  generated_at: string;
}

/** m³/h → L/min (the incident page speaks in litres per minute, like the owner's mockup). */
export function litresPerMinute(m3h: number): number {
  return Math.round((m3h * 1000) / 60);
}

/** Percentage change from a baseline, rounded; null without a usable baseline. */
export function percentChange(value: number | undefined, baseline: number | undefined | null): number | null {
  if (value == null || baseline == null || baseline <= 0) return null;
  return Math.round(((value - baseline) / baseline) * 100);
}

/** Inlet and outlet flow paired by time, in L/min, for the real-time chart. */
export function flowSeries(series: IncidentPageData["series"]): { t: number; inlet: number | null; outlet: number | null }[] {
  const by = new Map<number, { t: number; inlet: number | null; outlet: number | null }>();
  for (const p of series) {
    if (p.metric !== "flow_rate" && p.metric !== "outlet_flow") continue;
    const t = Date.parse(p.at);
    const row = by.get(t) ?? { t, inlet: null, outlet: null };
    if (p.metric === "flow_rate") row.inlet = litresPerMinute(p.value);
    else row.outlet = litresPerMinute(p.value);
    by.set(t, row);
  }
  return [...by.values()].sort((a, b) => a.t - b.t);
}

export type StageState = "done" | "current" | "pending" | "skipped";
export interface ResponseStage { key: string; label: string; at: string | null; state: StageState; note?: string }

/**
 * The response stages under the incident (Detected → Alerts sent → Pump stopped → Technician assigned → Repair →
 * Water restored → Resolved), each from a recorded fact. A stage without a fact is never shown as done.
 */
export function responseStages(d: Pick<IncidentPageData, "incident" | "controls" | "timeline" | "notifications">): ResponseStage[] {
  const i = d.incident;
  const firstEvent = (action: string) => d.timeline.find((e) => e.action === action)?.at ?? null;
  const stop = d.controls.find((c) => c.action === "stop_pump");
  const stopped = d.controls.find((c) => c.action === "stop_pump" && c.status === "confirmed");
  const alerted = d.notifications?.first_at ?? firstEvent("notified");
  const repaired = i.action_taken ? (firstEvent("work_recorded") ?? i.assigned_at) : null;
  const facts: Omit<ResponseStage, "state">[] = [
    { key: "detected", label: "Detected", at: i.detected_at },
    { key: "alerted", label: "Alerts sent", at: alerted },
    { key: "pump", label: "Pump stopped", at: stopped?.confirmed_at ?? null,
      note: stop ? (stopped ? undefined : stop.status === "awaiting_controller" ? "Awaiting controller" : "Not confirmed") : undefined },
    { key: "assigned", label: "Technician assigned", at: i.assigned_at },
    { key: "repair", label: "Repair recorded", at: repaired },
    { key: "restored", label: "Water restored", at: i.recovered_at },
    { key: "resolved", label: "Resolved", at: i.closed_at },
  ];
  // The pump stage only applies where a stop was requested.
  const list = stop ? facts : facts.filter((f) => f.key !== "pump");
  const lastDone = list.reduce((acc, f, idx) => (f.at ? idx : acc), -1);
  return list.map((f, idx) => ({
    ...f,
    state: f.at ? "done" : idx === lastDone + 1 && i.status !== "closed" ? "current" : i.status === "closed" ? "skipped" : "pending",
  }));
}

/** The incident page's status headline, in words. */
export function incidentHeadline(d: Pick<IncidentPageData, "incident" | "rule">): { label: string; line: string } {
  const i = d.incident;
  const leak = d.rule.condition === "flow_imbalance";
  if (i.status === "closed") return { label: "Resolved", line: i.outcome ? OUTCOME_LABEL[i.outcome] : "Closed" };
  if (i.status === "recovered") return { label: "Water restored", line: "Waiting for the incident to be closed." };
  if (i.action_taken) return { label: "Repair recorded", line: "Waiting for the readings to confirm water is flowing." };
  if (i.status === "assigned") return { label: leak ? "Leak repair in progress" : "Repair in progress", line: "A technician is assigned." };
  return { label: leak ? "Leak suspected" : "Fault in progress", line: leak ? "Water is lost on the rising main." : (i.evidence.suspected_cause ?? "") };
}
