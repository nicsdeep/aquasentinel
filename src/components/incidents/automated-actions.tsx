"use client";

import { useState } from "react";
import { Circle, CircleCheck, CircleX, Clock, Info, Power, PowerOff } from "lucide-react";
import { ConfirmIdentity } from "@/components/auth/confirm-identity";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { formatSiteTime } from "@/lib/format";
import { resultMessage, type IncidentPageData } from "@/lib/incidents";
import { getSupabase } from "@/lib/supabase/client";

const field = "mt-1 block w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-base";

/**
 * What AquaSentinel did on its own and what it asked the local controller to do. A pump counts as stopped or started
 * only when the controller confirms it; on a demonstration site that controller is simulated and says so.
 */
export function AutomatedActions({ d, canControl, pumpOn, onDone }: {
  d: IncidentPageData; canControl: boolean; pumpOn: boolean | null; onDone: () => void;
}) {
  const tz = d.site.timezone;
  const t = (iso: string | null | undefined) => (iso ? formatSiteTime(iso, tz) : "");
  const notified = d.notifications?.first_at ?? d.timeline.find((e) => e.action === "notified")?.at ?? null;
  const rows: { done: boolean | "failed" | "waiting"; text: string; at?: string | null; note?: string }[] = [
    { done: true, text: d.rule.condition === "flow_imbalance" ? "Leak detected from the readings" : "Problem detected", at: d.incident.detected_at },
    { done: !!notified, text: "Alert sent to the responsible team", at: notified },
  ];
  for (const c of d.controls) {
    const what = c.action === "stop_pump" ? "Pump stop" : "Pump start";
    const by = c.origin === "protective" ? "requested automatically" : `requested${c.requested_by ? ` by ${c.requested_by}` : ""}${c.channel === "sms" ? " by SMS" : ""}`;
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
      {canControl && d.incident.status !== "closed" && <PumpRequest d={d} pumpOn={pumpOn} onDone={onDone} />}
    </div>
  );
}

/** Ask the local controller to stop or start the pump (operator, technician or site administrator; recent code). */
function PumpRequest({ d, pumpOn, onDone }: { d: IncidentPageData; pumpOn: boolean | null; onDone: () => void }) {
  const { notify } = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [reauth, setReauth] = useState(false);
  const action = pumpOn === false ? "start_pump" : "stop_pump";
  const waiting = d.controls.some((c) => c.status === "awaiting_controller");
  const leakUnrepaired = d.rule.condition === "flow_imbalance" && !d.incident.action_taken && d.incident.status !== "recovered";
  const blocked = action === "start_pump" && leakUnrepaired;

  async function send() {
    setBusy(true);
    const { data, error } = await getSupabase()!.rpc("control_request", {
      p_site: d.site.id, p_incident: d.incident.id, p_action: action, p_reason: reason,
    });
    setBusy(false);
    if (error) return notify("error", "Could not reach the server. Check your connection and try again.");
    if (data === "reauth_required") return setReauth(true);
    if (data !== "ok") return notify("error", resultMessage(String(data)));
    notify("success", "Request sent. The pump changes only when the local controller confirms.");
    setOpen(false);
    setReason("");
    onDone();
  }

  return (
    <div className="border-t border-line pt-3">
      <Button variant="secondary" onClick={() => setOpen(true)} disabled={waiting || blocked || pumpOn == null}>
        {action === "stop_pump" ? <PowerOff className="size-4" aria-hidden /> : <Power className="size-4" aria-hidden />}
        {action === "stop_pump" ? "Request pump stop" : "Request pump start"}
      </Button>
      {(waiting || blocked) && (
        <p className="mt-1.5 text-xs text-ink-subtle">
          {waiting ? "A request is waiting for the local controller." : "Record the repair before asking to restart the pump."}
        </p>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title={action === "stop_pump" ? "Request pump stop" : "Request pump start"}
        description="AquaSentinel asks the local pump controller; it never switches the pump itself. The request counts only when the controller confirms it.">
        <label className="block text-sm font-medium">
          Reason
          <textarea required rows={2} className={field} value={reason} onChange={(e) => setReason(e.target.value)}
            placeholder={action === "stop_pump" ? "e.g. Water seen leaking at the river crossing" : "e.g. Pipe joint replaced and checked"} />
        </label>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={() => void send()}>Send request</Button>
        </div>
      </Dialog>
      <ConfirmIdentity open={reauth} onClose={() => setReauth(false)} onConfirmed={() => { setReauth(false); void send(); }} />
    </div>
  );
}
