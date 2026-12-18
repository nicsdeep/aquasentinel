"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, BellOff, BellRing, Check, ChevronRight, Reply } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { eventLabel, resultMessage, severityIcon } from "@/lib/comms/messages";
import { liveScheduler } from "@/lib/comms/use-live";
import { pushSupport, turnOffPush, turnOnPush, type PushSupport } from "@/lib/push/client";
import { TONE_CLASSES } from "@/lib/status";
import { getSupabase } from "@/lib/supabase/client";
import { cn } from "@/lib/cn";

interface Note {
  id: string;
  event_type: string;
  incident_id: string | null;
  severity: string;
  title: string;
  body: string;
  created_at: string;
  read_at: string | null;
  acknowledged_at: string | null;
}

const FIELDS = "id, event_type, incident_id, severity, title, body, created_at, read_at, acknowledged_at";

/** Notifications for the signed-in person, newest first; kept current by Realtime (no reload). */
function useNotifications(userId: string) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await getSupabase()!
      .from("notifications")
      .select(FIELDS)
      .eq("recipient_profile_id", userId)
      .contains("channels", ["inapp"])
      .order("created_at", { ascending: false })
      .limit(30);
    setFailed(!!error);
    if (!error) setNotes((data ?? []) as Note[]);
  }, [userId]);

  useEffect(() => {
    const db = getSupabase()!;
    const first = setTimeout(load, 0);
    const live = liveScheduler(() => void load(), 0);
    const channel = db
      .channel(`notifications-${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `recipient_profile_id=eq.${userId}` }, () => live.schedule())
      .subscribe();
    // Safety net for a dropped connection; Realtime is the normal path.
    const poll = setInterval(load, 60_000);
    return () => {
      clearTimeout(first);
      live.cancel();
      clearInterval(poll);
      db.removeChannel(channel);
    };
  }, [userId, load]);
  return { notes, failed, load };
}

function timeAgo(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString("en-KE", { day: "numeric", month: "short" });
}

function linkFor(n: Note) {
  if (n.incident_id) return `/alerts/${n.incident_id}`;
  if (n.event_type === "message_received" || n.event_type === "help_request") return "/communications";
  if (n.event_type.startsWith("maintenance_")) return "/maintenance";
  return null;
}

function Row({ note, onDone }: { note: Note; onDone: () => void }) {
  const { notify } = useToast();
  const [replying, setReplying] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"ack" | "reply" | null>(null);
  const sev = severityIcon(note.severity);
  const Icon = sev.icon;
  const href = linkFor(note);
  const canAck = note.event_type === "incident_detected" && !note.acknowledged_at;
  const canReply = note.event_type !== "reply" && note.event_type !== "direct_message";

  async function acknowledge() {
    setBusy("ack");
    const { data, error } = await getSupabase()!.rpc("notification_acknowledge", { p_id: note.id });
    setBusy(null);
    if (error || data !== "ok") return notify("error", resultMessage(error ? null : (data as string)));
    notify("success", "Acknowledged.");
    onDone();
  }

  async function reply(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy("reply");
    const { data, error } = await getSupabase()!.rpc("notification_reply", { p_id: note.id, p_body: text.trim() });
    setBusy(null);
    const result = data as { ok?: boolean; error?: string; reply?: string } | null;
    if (error || !result || result.error) return notify("error", resultMessage(error ? null : result?.error));
    setText("");
    setReplying(false);
    notify(result.ok ? "success" : "error", result.reply ?? "Reply sent.");
    onDone();
  }

  return (
    <li className={cn("rounded-2xl border p-4", note.read_at ? "border-line bg-surface" : "border-info/40 bg-info-soft/40")}>
      <div className="flex gap-3">
        <span className={cn("grid size-9 shrink-0 place-items-center rounded-full", TONE_CLASSES[sev.tone])} aria-hidden>
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-baseline justify-between gap-2">
            <span className="font-semibold text-ink">{note.title}</span>
            <span className="shrink-0 text-xs text-ink-subtle">{timeAgo(note.created_at)}</span>
          </p>
          <p className="mt-0.5 text-xs font-medium text-ink-subtle">
            {eventLabel(note.event_type)}
            {!note.read_at && <span className="text-accent"> · New</span>}
            {note.acknowledged_at && <span> · Acknowledged</span>}
          </p>
          <p className="mt-1.5 whitespace-pre-line break-words text-sm text-ink-muted">{note.body}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {canAck && (
              <Button variant="dark" className="min-h-10 px-4" loading={busy === "ack"} onClick={() => void acknowledge()}>
                <Check className="size-4" aria-hidden /> Acknowledge
              </Button>
            )}
            {canReply && (
              <Button variant="secondary" className="min-h-10 px-4" aria-expanded={replying} onClick={() => setReplying((r) => !r)}>
                <Reply className="size-4" aria-hidden /> Reply
              </Button>
            )}
            {href && (
              <Link href={href} className="inline-flex min-h-10 items-center gap-1 px-2 text-sm font-semibold text-accent hover:underline">
                Open <ChevronRight className="size-4" aria-hidden />
              </Link>
            )}
          </div>
          {replying && (
            <form onSubmit={(e) => void reply(e)} className="mt-3 flex flex-col gap-2">
              <label htmlFor={`reply-${note.id}`} className="text-sm font-semibold text-ink">Your reply</label>
              <input id={`reply-${note.id}`} value={text} onChange={(e) => setText(e.target.value)} maxLength={480} autoFocus
                className="block min-h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm"
                placeholder={note.incident_id ? "1 acknowledge · 2 assign · 3 resolved, or a message" : "Type a message"} />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={() => setReplying(false)}>Cancel</Button>
                <Button type="submit" variant="dark" loading={busy === "reply"} disabled={!text.trim()}>Send reply</Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </li>
  );
}

function PushToggle() {
  const { notify } = useToast();
  const [state, setState] = useState<PushSupport | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    pushSupport().then((s) => live && setState(s)).catch(() => live && setState("unsupported"));
    return () => {
      live = false;
    };
  }, []);
  if (!state || state === "unconfigured") return null;

  async function toggle() {
    setBusy(true);
    try {
      const next = state === "on" ? await turnOffPush() : await turnOnPush();
      setState(next);
      if (next === "on") notify("success", "Phone notifications are on for this device.");
      else if (next === "off" && state === "on") notify("success", "Phone notifications are off for this device.");
      else if (next === "denied") notify("error", "Notifications are blocked in this browser's settings.");
    } catch {
      notify("error", "Phone notifications could not be saved. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 flex items-center gap-3 rounded-2xl border border-line bg-surface p-4 text-sm">
      {state === "on" ? <BellRing className="size-5 shrink-0 text-accent" aria-hidden /> : <BellOff className="size-5 shrink-0 text-ink-subtle" aria-hidden />}
      <p className="min-w-0 flex-1 text-ink-muted">
        {state === "on" && "Phone notifications are on for this device."}
        {state === "off" && "Get alerts on this device even when AquaSentinel is closed."}
        {state === "denied" && "Notifications are blocked in this browser's settings."}
        {state === "unsupported" && "This browser can't show phone notifications. On iPhone, add AquaSentinel to the home screen first."}
      </p>
      {(state === "on" || state === "off") && (
        <Button variant="secondary" className="min-h-10 shrink-0 px-4" loading={busy} onClick={() => void toggle()}>
          {state === "on" ? "Turn off" : "Turn on"}
        </Button>
      )}
    </div>
  );
}

/** Top-bar bell for every signed-in person: unread count, the latest notifications, acknowledge and reply. */
export function NotificationBell({ userId }: { userId: string }) {
  const { notes, failed, load } = useNotifications(userId);
  const { notify } = useToast();
  const [open, setOpen] = useState(false);
  const unread = notes?.filter((n) => !n.read_at).length ?? 0;
  const seen = useRef<string[]>([]);

  async function markRead(ids: string[] | null) {
    const { error } = await getSupabase()!.rpc("notification_mark_read", { p_ids: ids });
    if (error) notify("error", "Could not mark as read. Check your connection and try again.");
    else void load();
  }

  function openPanel() {
    seen.current = (notes ?? []).filter((n) => !n.read_at).map((n) => n.id);
    setOpen(true);
  }

  function close() {
    setOpen(false);
    // What was on screen when the panel opened has now been seen.
    if (seen.current.length) void markRead(seen.current);
    seen.current = [];
  }

  return (
    <>
      <button type="button" onClick={openPanel} className="relative grid size-11 place-items-center rounded-full text-ink hover:bg-surface-muted"
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}>
        <Bell className="size-5" aria-hidden />
        {unread > 0 && (
          <span className="absolute right-1 top-1 grid min-w-5 place-items-center rounded-full bg-crit px-1 text-[11px] font-bold leading-5 text-white tabular-nums" aria-hidden>
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      <Sheet open={open} onClose={close} title="Notifications">
        {/* The top bar keeps its items on one line (nowrap); the panel's text must wrap. */}
        <div className="whitespace-normal">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-ink-muted" aria-live="polite">{unread ? `${unread} unread` : "All caught up"}</p>
          {unread > 0 && (
            <Button variant="link" className="text-sm font-semibold" onClick={() => void markRead(null)}>Mark all as read</Button>
          )}
        </div>
        {failed && <p className="mt-3 rounded-xl bg-crit-soft p-3 text-sm font-medium text-crit" role="alert">Notifications could not be loaded. Check your connection.</p>}
        {!notes && !failed && <div className="mt-3 h-40 animate-pulse rounded-2xl bg-surface-muted" aria-label="Loading notifications" />}
        {notes && notes.length === 0 && <p className="mt-6 text-center text-sm text-ink-muted">No notifications yet.</p>}
        {notes && notes.length > 0 && (
          <ul className="mt-3 flex flex-col gap-3">
            {notes.map((n) => <Row key={n.id} note={n} onDone={() => void load()} />)}
          </ul>
        )}
        <PushToggle />
        </div>
      </Sheet>
    </>
  );
}
