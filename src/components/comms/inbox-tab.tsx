"use client";

import { useState } from "react";
import { Inbox, MessageSquare, Reply, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { resultMessage, smsParts } from "@/lib/comms/messages";
import { must, useLive } from "@/lib/comms/use-live";
import { getSupabase } from "@/lib/supabase/client";
import type { TabProps } from "./communications-screen";
import { Empty, Failed, Loading, when } from "./parts";

interface Incoming {
  id: string;
  channel: "sms" | "app";
  body: string;
  created_at: string;
  phone_masked: string;
  profile: { full_name: string } | null;
  contact: { full_name: string | null; phone_masked: string; opted_out_at: string | null } | null;
  incident: { reference: string } | null;
}

/** Incoming SMS and app replies for the site, newest first, each answerable on the channel it came from. */
export function InboxTab({ siteId, withReauth }: TabProps) {
  const { data, failed } = useLive(siteId, ["sms_messages"], async () =>
    must(
      await getSupabase()!
        .from("sms_messages")
        .select("id, channel, body, created_at, phone_masked, profile:profiles(full_name), contact:community_contacts(full_name, phone_masked, opted_out_at), incident:incidents(reference)")
        .eq("site_id", siteId)
        .eq("direction", "inbound")
        .order("created_at", { ascending: false })
        .limit(50),
    ) as unknown as Incoming[],
  );

  if (failed) return <Failed what="the inbox" />;
  if (!data) return <Loading />;
  if (!data.length) return <Empty icon={Inbox} text="No messages yet. Replies by SMS and in the app appear here." />;
  return (
    <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
      {data.map((m) => <Message key={m.id} m={m} withReauth={withReauth} />)}
    </ul>
  );
}

function Message({ m, withReauth }: { m: Incoming; withReauth: TabProps["withReauth"] }) {
  const { notify } = useToast();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const sender = m.profile?.full_name ?? m.contact?.full_name ?? m.contact?.phone_masked ?? m.phone_masked ?? "Unknown";
  const optedOut = !!m.contact?.opted_out_at;
  const parts = smsParts(text);

  async function send() {
    setBusy(true);
    const { data, error } = await getSupabase()!.rpc("comms_reply", { p_message: m.id, p_text: text.trim() });
    setBusy(false);
    if (data === "reauth_required") return withReauth(() => void send());
    if (error || data !== "ok") return notify("error", resultMessage(error ? null : (data as string)));
    notify("success", m.channel === "sms" ? "Reply queued for SMS. Its status is in Delivery history." : "Reply sent in the app.");
    setText("");
    setOpen(false);
  }

  return (
    <li className="px-4 py-4">
      <div className="flex gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-info-soft text-accent" aria-hidden>
          {m.channel === "sms" ? <Smartphone className="size-4" /> : <MessageSquare className="size-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-semibold text-ink">{sender}</span>
            <span className="text-xs text-ink-subtle">
              {m.channel === "sms" ? "SMS" : "In the app"} · {when(m.created_at)}
              {m.contact && " · Community contact"}
              {m.incident && ` · ${m.incident.reference}`}
            </span>
          </p>
          <p className="mt-1 whitespace-pre-line break-words text-sm text-ink">{m.body}</p>
          {!open && !optedOut && (
            <Button variant="secondary" className="mt-3 min-h-10 px-4" onClick={() => setOpen(true)}>
              <Reply className="size-4" aria-hidden /> Reply
            </Button>
          )}
          {optedOut && <p className="mt-2 text-xs text-ink-subtle">This contact opted out, so they can&apos;t be messaged.</p>}
          {open && (
            <form className="mt-3 flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
              <label htmlFor={`r-${m.id}`} className="text-sm font-semibold text-ink">
                Reply {m.channel === "sms" ? "by SMS" : "in the app"}
              </label>
              <textarea id={`r-${m.id}`} rows={3} maxLength={300} value={text} onChange={(e) => setText(e.target.value)} autoFocus
                className="block w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm" />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-ink-subtle tabular-nums">
                  {parts.chars}/300{m.channel === "sms" && parts.parts > 0 && ` · ${parts.parts} SMS`}
                </span>
                <span className="flex gap-2">
                  <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
                  <Button type="submit" variant="dark" loading={busy} disabled={!text.trim()}>Send reply</Button>
                </span>
              </div>
            </form>
          )}
        </div>
      </div>
    </li>
  );
}
