"use client";

import { Circle, CircleCheck, CircleX, Clock, Info } from "lucide-react";
import { formatSiteTime } from "@/lib/format";
import type { IncidentPageData } from "@/lib/incidents";

/**
 * What AquaSentinel did on its own and what it asked the local controller to do. A pump counts as stopped or started
 * only when the controller confirms it; on a demonstration site that controller is simulated and says so.
 */
export function AutomatedActions({ d }: { d: IncidentPageData }) {
  const tz = d.site.timezone;
  const t = (iso: string | null | undefined) => (iso ? formatSiteTime(iso, tz) : "");
  const notified = d.notifications?.first_at ?? d.timeline.find((e) => e.action === "notified")?.at ?? null;
  const rows: { done: boolean | "failed" | "waiting"; text: string; at?: string | null; note?: string }[] = [
    { done: true, text: d.rule.condition === "flow_imbalance" ? "Leak detected from the readings" : "Problem detected", at: d.incident.detected_at },
    { done: !!notified, text: "Alert sent to the responsible team", at: notified },
  ];
  for (const c of d.controls) {
    const what = c.action === "stop_pump" ? "Pump stop" : "Pump start";
    const by = c.origin === "protective" ? "requested automatically" : c.origin === "automatic" ? "requested automatically (tank level)" : `requested${c.requested_by ? ` by ${c.requested_by}` : ""}${c.channel === "sms" ? " by SMS" : ""}`;
    rows.push({ done: true, text: `${what} ${by}`, at: c.requested_at });
    rows.push(c.status === "confirmed"
      ? { done: true, text: c.action === "stop_pump" ? "Pump stopped: controller confirmed" : "Pump started: controller confirmed", at: c.confirmed_at,
          note: c.controller === "simulated" ? "Simulated local controller (demonstration site)." : undefined }
      : c.status === "awaiting_controller"
        ? { done: "waiting", text: "Waiting for the local controller to confirm", note: c.controller === "field" ? "Remote control is not installed here: act at the site." : undefined }
        : { done: "failed", text: c.status === "expired" ? "No confirmation from the local controller" : "The controller refused the request", note: c.result_note ?? undefined });
  }
  rows.push({ done: !!d.incident.assigned_at, text: "Technician assigned", at: d.incident.assigned_at });
  rows.push({ done: !!d.incident.recovered_at, text: "Water restored and verified", at: d.incident.recovered_at });

  return (
    <div className="space-y-3">
      <ul className="space-y-2">
        {rows.map((r, idx) => (
          <li key={idx} className="flex gap-2.5 text-sm">
            {r.done === true ? <CircleCheck className="mt-0.5 size-[18px] shrink-0 text-ok" aria-label="Done" />
              : r.done === "waiting" ? <Clock className="mt-0.5 size-[18px] shrink-0 text-warn" aria-label="Waiting" />
              : r.done === "failed" ? <CircleX className="mt-0.5 size-[18px] shrink-0 text-crit" aria-label="Not confirmed" />
              : <Circle className="mt-0.5 size-[18px] shrink-0 text-ink-subtle" aria-label="Not yet" />}
            <span className="min-w-0">
              <span className={r.done === false ? "text-ink-muted" : "text-ink"}>{r.text}</span>
              {r.at && <span className="text-ink-subtle"> ({t(r.at)})</span>}
              {r.note && <span className="mt-0.5 flex items-start gap-1 text-xs text-ink-subtle"><Info className="mt-px size-3.5 shrink-0" aria-hidden />{r.note}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
