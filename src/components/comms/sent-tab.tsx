"use client";

import { Send } from "lucide-react";
import { AUDIENCE_LABEL, eventLabel, smsState, type Audience } from "@/lib/comms/messages";
import { must, useLive } from "@/lib/comms/use-live";
import { getSupabase } from "@/lib/supabase/client";
import type { TabProps } from "./communications-screen";
import { Empty, Failed, Loading, StatePill, when } from "./parts";

interface Row {
  event_id: string;
  event_type: string;
  title: string;
  locale: string;
  audience: Audience;
  created_at: string;
  read_at: string | null;
  acknowledged_at: string | null;
  push_status: string;
  channels: string[];
  creator: { full_name: string } | null;
  sms: { status: string; is_simulated: boolean; channel: string }[];
}

export interface SentEvent {
  id: string;
  type: string;
  title: string;
  at: string;
  by: string | null;
  audiences: Audience[];
  recipients: number;
  inApp: number;
  read: number;
  acknowledged: number;
  sms: Record<string, number>;
  pushSent: number;
}

/** One line per event: what was sent, to whom, and what each channel honestly reports. */
export function groupEvents(rows: Row[]): SentEvent[] {
  const map = new Map<string, SentEvent>();
  for (const r of rows) {
    const e = map.get(r.event_id) ?? {
      id: r.event_id, type: r.event_type, title: r.title, at: r.created_at, by: r.creator?.full_name ?? null,
      audiences: [], recipients: 0, inApp: 0, read: 0, acknowledged: 0, sms: {}, pushSent: 0,
    };
    if (r.locale === "en") e.title = r.title;
    if (!e.audiences.includes(r.audience)) e.audiences.push(r.audience);
    e.recipients += 1;
    if (r.channels.includes("inapp")) e.inApp += 1;
    if (r.read_at) e.read += 1;
    if (r.acknowledged_at) e.acknowledged += 1;
    if (r.push_status === "sent") e.pushSent += 1;
    for (const s of r.sms) {
      const label = smsState(s).label;
      e.sms[label] = (e.sms[label] ?? 0) + 1;
    }
    map.set(r.event_id, e);
  }
  return [...map.values()];
}

export function SentTab({ siteId }: TabProps) {
  const { data, failed } = useLive(siteId, ["notifications", "sms_messages"], async () =>
    groupEvents(
      must(
        await getSupabase()!
          .from("notifications")
          .select("event_id, event_type, title, locale, audience, created_at, read_at, acknowledged_at, push_status, channels, creator:profiles!notifications_created_by_fkey(full_name), sms:sms_messages(status, is_simulated, channel)")
          .eq("site_id", siteId)
          .not("event_type", "in", "(reply,message_received)")
          .order("created_at", { ascending: false })
          .limit(300),
      ) as unknown as Row[],
    ),
  );

  if (failed) return <Failed what="sent messages" />;
  if (!data) return <Loading />;
  if (!data.length) return <Empty icon={Send} text="Nothing sent yet. Alerts, job updates and announcements appear here." />;
  return (
    <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
      {data.map((e) => (
        <li key={e.id} className="flex flex-col gap-2 px-4 py-4 md:flex-row md:items-center md:gap-6">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-ink-subtle">{eventLabel(e.type)} · {when(e.at)}{e.by && ` · by ${e.by}`}</p>
            <p className="mt-0.5 truncate font-semibold text-ink">{e.title}</p>
            <p className="mt-0.5 text-sm text-ink-muted">
              {e.recipients} {e.recipients === 1 ? "person" : "people"}: {e.audiences.map((a) => AUDIENCE_LABEL[a]).join(", ")}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 md:max-w-sm md:justify-end">
            {Object.entries(e.sms).map(([label, n]) => (
              <StatePill key={label} state={{ ...smsState({ status: statusOf(label), is_simulated: false, channel: label === "Shown in app" ? "app" : "sms" }), label: `SMS ${label.toLowerCase()} ${n}` }} />
            ))}
            {e.pushSent > 0 && <StatePill state={{ label: `Push sent ${e.pushSent}`, tone: "info", icon: Send }} />}
            {e.inApp > 0 && (
              <span className="text-xs text-ink-subtle tabular-nums">Read in app {e.read}/{e.inApp}{e.acknowledged > 0 && ` · acknowledged ${e.acknowledged}`}</span>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

function statusOf(label: string) {
  return { Failed: "failed", Delivered: "delivered", Queued: "queued", Received: "received" }[label] ?? "sent";
}
