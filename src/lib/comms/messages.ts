import { CircleAlert, CircleCheck, Clock, Info, Send, TriangleAlert, type LucideIcon } from "lucide-react";
import type { Tone } from "@/lib/status";

/**
 * Communications: wording and status rules shared by the bell and the Communications module. The database
 * (_notify, sms_messages) is the source of truth; this file only turns its codes into words.
 */

export type Audience = "admin" | "operator" | "committee" | "technician" | "community";

export const AUDIENCE_LABEL: Record<Audience, string> = {
  admin: "Administrators",
  operator: "Owners and operators",
  committee: "Water committee",
  technician: "Technicians",
  community: "Community contacts",
};

export const EVENT_LABEL: Record<string, string> = {
  incident_detected: "Alert",
  incident_assigned: "Job assigned",
  incident_recovered: "Flow restored",
  incident_closed: "Incident closed",
  service_disruption: "Service notice",
  service_restored: "Service restored",
  help_request: "Help requested",
  message_received: "New message",
  announcement: "Announcement",
  reply: "Reply",
  direct_message: "Message",
};

export const eventLabel = (type: string) => EVENT_LABEL[type] ?? type.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

export interface DeliveryState {
  label: string;
  tone: Tone;
  icon: LucideIcon;
}

/**
 * SMS status in words. "Delivered" only when Africa's Talking confirmed delivery to a real phone; demonstration
 * messages are recorded as "Sent" and never texted; "Sent" means the provider accepted it, not that it arrived.
 */
export function smsState(m: { status: string; is_simulated: boolean; channel?: string }): DeliveryState {
  if (m.channel === "app") return { label: "Shown in app", tone: "info", icon: Info };
  if (m.status === "failed") return { label: "Failed", tone: "crit", icon: CircleAlert };
  if (m.status === "delivered" && !m.is_simulated) return { label: "Delivered", tone: "ok", icon: CircleCheck };
  if (m.status === "queued") return { label: "Queued", tone: "off", icon: Clock };
  if (m.status === "received") return { label: "Received", tone: "info", icon: Info };
  return { label: "Sent", tone: "info", icon: Send };
}

/** Push status in words. Browsers give no delivery receipt, so the best a push can be is "Sent". */
export function pushState(status: string): DeliveryState | null {
  if (status === "pending") return { label: "Queued", tone: "off", icon: Clock };
  if (status === "sent") return { label: "Sent", tone: "info", icon: Send };
  if (status === "failed") return { label: "Failed", tone: "crit", icon: CircleAlert };
  return null;
}

export function severityIcon(severity: string): { icon: LucideIcon; tone: Tone } {
  if (severity === "needs_attention") return { icon: CircleAlert, tone: "crit" };
  if (severity === "warning") return { icon: TriangleAlert, tone: "warn" };
  return { icon: Info, tone: "info" };
}

/** SMS length: 160 plain characters per message (70 when the text needs Unicode), 153/67 when split. */
export function smsParts(text: string): { chars: number; parts: number } {
  const chars = [...text].length;
  // GSM 03.38 basic set (approximation, enough for an honest counter).
  const gsm = /^[\n\r A-Za-z0-9@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà^{}\\[~\]|€]*$/.test(text);
  const single = gsm ? 160 : 70;
  const multi = gsm ? 153 : 67;
  return { chars, parts: chars === 0 ? 0 : chars <= single ? 1 : Math.ceil(chars / multi) };
}

/** Placeholders a template uses, e.g. {reference}. */
export const placeholders = (text: string) => [...new Set([...text.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]))];

/** Sample values for previews in the template editor (never sent). */
export const SAMPLE: Record<string, string> = {
  reference: "AS-0042",
  site: "Ngomano water system",
  alert: "Pump on, no flow",
  evidence: "Pump running but flow 0.0 m³/h for 10 min.",
  action: "Check the intake screen and the pump.",
  technician: "Otieno",
  outcome: "fault repaired",
  sender: "Mwende",
  text: "Is the water back?",
  title: "Water off on Tuesday",
  body: "Repairs from 9 to 12.",
};

export const renderSample = (text: string) => text.replace(/\{([a-z_]+)\}/g, (_, k: string) => SAMPLE[k] ?? "");

const RESULTS: Record<string, string> = {
  ok: "Done.",
  not_authorised: "You can't do this with your role.",
  not_found: "This message no longer exists.",
  reauth_required: "Confirm it's you to continue.",
  invalid_text: "Check the text: it is empty or too long.",
  invalid_audience: "Choose at least one group.",
  no_recipients: "Nobody in the chosen groups can receive this.",
  not_retryable: "Only failed SMS can be sent again.",
  too_old: "This SMS is more than a day old. Send a new announcement instead.",
  opted_out: "This person opted out of messages.",
  invalid_phone: "Enter the number in full, starting with +254.",
  invalid_language: "Choose English or Kiswahili.",
  consent_required: "Record how the person agreed to receive messages.",
  duplicate: "This number is already a contact.",
  not_delivered: "Nobody could receive this message.",
};

export const resultMessage = (code: string | null | undefined) =>
  (code && RESULTS[code]) || "Something went wrong. Check your connection and try again.";

/** Kenyan numbers typed locally (07…, 01…, 7…) become E.164 (+2547…); anything else must already be E.164. */
export function toE164(input: string): string | null {
  const digits = input.replace(/[\s()-]/g, "");
  if (/^\+[1-9]\d{7,14}$/.test(digits)) return digits;
  if (/^0[17]\d{8}$/.test(digits)) return `+254${digits.slice(1)}`;
  if (/^[17]\d{8}$/.test(digits)) return `+254${digits}`;
  if (/^254[17]\d{8}$/.test(digits)) return `+${digits}`;
  return null;
}
