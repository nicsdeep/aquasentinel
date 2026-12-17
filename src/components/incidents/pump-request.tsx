"use client";

import { useState, type ReactNode } from "react";
import { Power, PowerOff } from "lucide-react";
import { ConfirmIdentity } from "@/components/auth/confirm-identity";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { useAdminScope } from "@/lib/auth/admin-scope";
import { useSession } from "@/lib/auth/session";
import { useWorkspacePreview } from "@/lib/auth/workspace-preview";
import { must, useLive } from "@/lib/comms/use-live";
import { resultMessage } from "@/lib/incidents";
import { getSupabase } from "@/lib/supabase/client";

const field = "mt-1 block w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-base";

/**
 * Ask the local controller to stop or start the pump (operator, technician or site administrator; recent code; the
 * database checks the role and safety again). One component for the incident page and the water system dashboard, so
 * the pump can be stopped from wherever the person is working on that system. AquaSentinel never switches the pump
 * itself: the request counts only when the controller confirms it.
 */
export function PumpRequest({ siteId, incidentId, pumpOn, waiting, blocked, onDone, fixedAction, trigger }: {
  siteId: string;
  incidentId: string | null;
  pumpOn: boolean | null;
  waiting: boolean;
  /** Why a restart is refused here (e.g. an unrepaired leak), or null. */
  blocked: string | null;
  onDone: () => void;
  /** Always this action (Quick actions show Stop and Start side by side); otherwise it follows the pump's state. */
  fixedAction?: "stop_pump" | "start_pump";
  /** A custom trigger (e.g. a Quick actions row) instead of the secondary button. */
  trigger?: (t: { open: () => void; disabled: boolean; why: string | undefined; label: string }) => ReactNode;
}) {
  const { notify } = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [reauth, setReauth] = useState(false);
  const action = fixedAction ?? (pumpOn === false ? "start_pump" : "stop_pump");
  const refused = action === "start_pump" ? blocked : null;
  const already = fixedAction && pumpOn != null && (fixedAction === "stop_pump" ? !pumpOn : pumpOn)
    ? (fixedAction === "stop_pump" ? "The pump is already stopped." : "The pump is already running.") : null;
  const disabled = waiting || !!refused || pumpOn == null || !!already;
  const why = waiting ? "A request is waiting for the local controller." : refused ?? already ?? (pumpOn == null ? "No pump reading yet." : undefined);
  const label = waiting ? "Waiting for the controller" : action === "stop_pump" ? "Stop pump" : "Start pump";

  async function send() {
    setBusy(true);
    const { data, error } = await getSupabase()!.rpc("control_request", {
      p_site: siteId, p_incident: incidentId, p_action: action, p_reason: reason,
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
    <>
      {trigger ? trigger({ open: () => setOpen(true), disabled, why, label }) : (
        <Button variant="secondary" onClick={() => setOpen(true)} disabled={disabled} title={why}>
          {action === "stop_pump" ? <PowerOff className="size-4" aria-hidden /> : <Power className="size-4" aria-hidden />}
          {label}
        </Button>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title={action === "stop_pump" ? "Request pump stop" : "Request pump start"}
        description="AquaSentinel asks the local pump controller; it never switches the pump itself. The request counts only when the controller confirms it.">
        <label className="block text-sm font-medium">
          Reason
          <textarea required rows={2} className={field} value={reason} onChange={(e) => setReason(e.target.value)}
            placeholder={action === "stop_pump" ? "e.g. Pump fault: stop it so no water is wasted" : "e.g. Pump repaired and checked"} />
        </label>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          <Button variant="primary" loading={busy} disabled={!reason.trim()} onClick={() => void send()}>Send request</Button>
        </div>
      </Dialog>
      <ConfirmIdentity open={reauth} onClose={() => setReauth(false)} onConfirmed={() => { setReauth(false); void send(); }} />
    </>
  );
}

/**
 * The pump request on a water system's dashboard, for the people allowed to ask (operator, technician, site
 * administrator), never in a preview. Live: the button follows the pump's state and a waiting request.
 */
export function SitePumpControl({ siteId, pumpOn }: { siteId: string | undefined; pumpOn: boolean | null }) {
  const session = useSession();
  const scope = useAdminScope();
  const { preview } = useWorkspacePreview();
  const role = session.status === "signed_in" ? session.memberships.find((m) => m.siteId === siteId)?.role : undefined;
  const allowed = !!siteId && !preview && !scope.readOnly && (role === "operator" || role === "technician" || role === "admin");
  const { data, reload } = useLive<{ waiting: boolean }>(allowed ? siteId! : null, ["control_requests"], async () => {
    if (!allowed) return { waiting: false };
    const rows = must(await getSupabase()!.from("control_requests").select("id").eq("site_id", siteId!).eq("status", "awaiting_controller").limit(1)) as unknown[];
    return { waiting: rows.length > 0 };
  }, `${siteId}-${allowed}`);
  if (!allowed) return null;
  return (
    <div className="mt-3 border-t border-line pt-3">
      <PumpRequest siteId={siteId!} incidentId={null} pumpOn={pumpOn} waiting={!!data?.waiting} blocked={null} onDone={() => void reload()} />
    </div>
  );
}
