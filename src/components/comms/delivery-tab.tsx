"use client";

import { useState } from "react";
import { ListChecks, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { eventLabel, pushState, resultMessage, smsState } from "@/lib/comms/messages";
import { must, useLive } from "@/lib/comms/use-live";
import { getSupabase } from "@/lib/supabase/client";
import { cn } from "@/lib/cn";
import type { TabProps } from "./communications-screen";
import { Empty, Failed, Loading, StatePill, when } from "./parts";

interface SmsRow {
  id: string;
  status: string;
  is_simulated: boolean;
  channel: string;
  phone_masked: string;
  error: string | null;
  provider_message_id: string | null;
  attempts: number;
  created_at: string;
  delivered_at: string | null;
  profile: { full_name: string } | null;
  contact: { full_name: string | null } | null;
  notification: { event_type: string } | null;
}

interface PushRow {
  id: string;
  event_type: string;
  push_status: string;
  created_at: string;
  recipient: { full_name: string } | null;
}

interface Delivery {
  key: string;
  channel: "SMS" | "Push";
  to: string;
  event: string;
  at: string;
  sms?: SmsRow;
  push?: PushRow;
}

/** Every SMS and push delivery with its honest status; failed SMS can be sent again. */
export function DeliveryTab({ siteId, withReauth }: TabProps) {
  const { notify } = useToast();
  const [onlyFailed, setOnlyFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const { data, failed } = useLive(siteId, ["sms_messages", "notifications"], async () => {
    const db = getSupabase()!;
    const [sms, push] = await Promise.all([
      db.from("sms_messages")
        .select("id, status, is_simulated, channel, phone_masked, error, provider_message_id, attempts, created_at, delivered_at, profile:profiles(full_name), contact:community_contacts(full_name), notification:notifications(event_type)")
        .eq("site_id", siteId).eq("direction", "outbound").eq("channel", "sms")
        .order("created_at", { ascending: false }).limit(150),
      db.from("notifications")
        .select("id, event_type, push_status, created_at, recipient:profiles!notifications_recipient_profile_id_fkey(full_name)")
        .eq("site_id", siteId).neq("push_status", "none")
        .order("created_at", { ascending: false }).limit(100),
    ]);
    const rows: Delivery[] = [
      ...(must(sms) as unknown as SmsRow[]).map((s) => ({
        key: `s-${s.id}`, channel: "SMS" as const, to: s.profile?.full_name ?? s.contact?.full_name ?? s.phone_masked,
        event: s.notification ? eventLabel(s.notification.event_type) : "SMS", at: s.created_at, sms: s,
      })),
      ...(must(push) as unknown as PushRow[]).map((p) => ({
        key: `p-${p.id}`, channel: "Push" as const, to: p.recipient?.full_name ?? "", event: eventLabel(p.event_type), at: p.created_at, push: p,
      })),
    ];
    return rows.sort((a, b) => b.at.localeCompare(a.at));
  });

  async function retry(id: string) {
    setBusy(id);
    const { data: res, error } = await getSupabase()!.rpc("comms_retry", { p_sms: id });
    setBusy(null);
    if (res === "reauth_required") return withReauth(() => void retry(id));
    if (error || res !== "ok") return notify("error", resultMessage(error ? null : (res as string)));
    notify("success", "Queued again. The status updates here when Africa's Talking answers.");
  }

  const stateOf = (d: Delivery) => (d.sms ? smsState(d.sms) : pushState(d.push!.push_status)!);
  const rows = (data ?? []).filter((d) => !onlyFailed || stateOf(d).label === "Failed");
  const failedCount = (data ?? []).filter((d) => stateOf(d).label === "Failed").length;

  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label="Filter deliveries" className="flex gap-2">
        {[false, true].map((f) => (
          <button key={String(f)} type="button" aria-pressed={onlyFailed === f} onClick={() => setOnlyFailed(f)}
            className={cn("flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-medium",
              onlyFailed === f ? "border-accent bg-info-soft text-accent" : "border-line bg-surface text-ink-muted hover:text-ink")}>
            {f ? "Failed" : "All deliveries"}
            {f && <span className="tabular-nums font-semibold">{failedCount}</span>}
          </button>
        ))}
      </div>
      <p className="text-xs text-ink-muted">
        Delivered means Africa&apos;s Talking confirmed the SMS reached the phone. Sent means it was accepted or recorded, not yet confirmed.
        Push can only be sent; browsers don&apos;t confirm delivery.
      </p>
      {failed && <Failed what="delivery history" />}
      {!data && !failed && <Loading />}
      {data && rows.length === 0 && <Empty icon={ListChecks} text={onlyFailed ? "No failed deliveries." : "Nothing has been sent yet."} />}
      {rows.length > 0 && (
        <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
          {rows.map((d) => (
            <li key={d.key} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-ink">{d.to}</p>
                <p className="text-xs text-ink-muted">
                  {d.channel} · {d.event} · {when(d.at)}
                  {d.sms?.delivered_at && ` · delivered ${when(d.sms.delivered_at)}`}
                  {d.sms?.provider_message_id && ` · ref ${d.sms.provider_message_id}`}
                  {d.sms && d.sms.attempts > 1 && ` · ${d.sms.attempts} attempts`}
                </p>
                {d.sms?.error && stateOf(d).label === "Failed" && <p className="text-xs text-crit">{d.sms.error}</p>}
              </div>
              <StatePill state={stateOf(d)} />
              {d.sms && d.sms.status === "failed" && !d.sms.is_simulated && (
                <Button variant="secondary" className="min-h-10 px-4" loading={busy === d.sms.id} onClick={() => void retry(d.sms!.id)}>
                  <RotateCcw className="size-4" aria-hidden /> Send again
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
