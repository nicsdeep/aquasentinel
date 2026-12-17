"use client";

import { useState } from "react";
import { Ban, Megaphone, Pencil, UserPlus, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { AUDIENCE_LABEL, resultMessage, smsParts, toE164, type Audience } from "@/lib/comms/messages";
import { must, useLive } from "@/lib/comms/use-live";
import { getSupabase } from "@/lib/supabase/client";
import { cn } from "@/lib/cn";
import type { TabProps } from "./communications-screen";
import { Empty, Failed, field, Loading, when } from "./parts";
import { groupEvents } from "./sent-tab";

interface Contact {
  id: string;
  full_name: string | null;
  phone_masked: string;
  locale: "en" | "sw";
  consent_source: string;
  consent_at: string;
  opted_out_at: string | null;
}

const AUDIENCES: Audience[] = ["operator", "committee", "technician", "admin", "community"];

/** Announcements (one orange action: New announcement) and the community contacts they can reach by SMS. */
export function AnnouncementsTab(props: TabProps) {
  const { siteId } = props;
  const [composing, setComposing] = useState(false);
  const past = useLive(siteId, ["notifications"], async () =>
    groupEvents(
      must(
        await getSupabase()!
          .from("notifications")
          .select("event_id, event_type, title, locale, audience, created_at, read_at, acknowledged_at, push_status, channels, creator:profiles!notifications_created_by_fkey(full_name), sms:sms_messages(status, is_simulated, channel)")
          .eq("site_id", siteId)
          .eq("event_type", "announcement")
          .order("created_at", { ascending: false })
          .limit(200),
      ) as never,
    ),
  );

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3" aria-labelledby="ann-h">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="ann-h" className="text-lg font-semibold text-ink">Announcements</h2>
            <p className="text-sm text-ink-muted">Planned interruptions, rationing or meetings, in English and Kiswahili.</p>
          </div>
          <Button variant="primary" onClick={() => setComposing(true)}>
            <Megaphone className="size-4" aria-hidden /> New announcement
          </Button>
        </div>
        {past.failed && <Failed what="announcements" />}
        {!past.data && !past.failed && <Loading />}
        {past.data && past.data.length === 0 && <Empty icon={Megaphone} text="No announcements yet." />}
        {past.data && past.data.length > 0 && (
          <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
            {past.data.map((e) => (
              <li key={e.id} className="px-4 py-3">
                <p className="text-xs font-semibold text-ink-subtle">{when(e.at)}{e.by && ` · by ${e.by}`}</p>
                <p className="font-semibold text-ink">{e.title}</p>
                <p className="text-sm text-ink-muted">
                  {e.recipients} {e.recipients === 1 ? "person" : "people"}: {e.audiences.map((a) => AUDIENCE_LABEL[a]).join(", ")}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Contacts {...props} />
      <Compose {...props} open={composing} onClose={() => setComposing(false)} />
    </div>
  );
}

function Compose({ siteId, withReauth, open, onClose }: TabProps & { open: boolean; onClose: () => void }) {
  const { notify } = useToast();
  const [chosen, setChosen] = useState<Audience[]>([]);
  const [text, setText] = useState({ title_en: "", body_en: "", title_sw: "", body_sw: "" });
  const [busy, setBusy] = useState(false);
  const counts = useLive(siteId, ["community_contacts"], async () =>
    must(await getSupabase()!.rpc("comms_audience_counts", { p_site: siteId })) as Record<Audience, number>,
  );
  const people = chosen.reduce((n, a) => n + (counts.data?.[a] ?? 0), 0);
  const ready = chosen.length > 0 && text.title_en.trim() && text.body_en.trim() && text.title_sw.trim() && text.body_sw.trim();
  const sms = (title: string, body: string) => smsParts(`AquaSentinel: ${title}. ${body}`);

  async function send() {
    setBusy(true);
    const { data, error } = await getSupabase()!.rpc("comms_send_announcement", {
      p_site: siteId, p_audiences: chosen, p_title_en: text.title_en, p_body_en: text.body_en, p_title_sw: text.title_sw, p_body_sw: text.body_sw,
    });
    setBusy(false);
    const res = data as { ok?: boolean; error?: string; recipients?: number } | null;
    if (res?.error === "reauth_required") return withReauth(() => void send());
    if (error || !res?.ok) return notify("error", resultMessage(error ? null : res?.error));
    notify("success", `Sent to ${res.recipients} ${res.recipients === 1 ? "person" : "people"}. SMS progress is in Delivery history.`);
    setText({ title_en: "", body_en: "", title_sw: "", body_sw: "" });
    setChosen([]);
    onClose();
  }

  const input = (key: keyof typeof text, label: string, max: number, multi = false) => (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold text-ink">{label}</span>
      {multi ? (
        <textarea rows={3} maxLength={max} value={text[key]} onChange={(e) => setText({ ...text, [key]: e.target.value })}
          className="block w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm" />
      ) : (
        <input maxLength={max} value={text[key]} onChange={(e) => setText({ ...text, [key]: e.target.value })} className={field} />
      )}
    </label>
  );

  return (
    <Sheet open={open} onClose={onClose} title="New announcement">
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-semibold text-ink">Send to</legend>
          {AUDIENCES.map((a) => (
            <label key={a} className="flex min-h-11 items-center gap-3 rounded-xl border border-line bg-surface px-3 text-sm">
              <input type="checkbox" className="size-4 accent-accent" checked={chosen.includes(a)}
                onChange={(e) => setChosen(e.target.checked ? [...chosen, a] : chosen.filter((x) => x !== a))} />
              <span className="flex-1 text-ink">{AUDIENCE_LABEL[a]}</span>
              <span className="text-ink-subtle tabular-nums">{counts.data?.[a] ?? "…"}</span>
            </label>
          ))}
          <p className="text-xs text-ink-muted">Each person gets it in their own language. Community contacts get it by SMS only.</p>
        </fieldset>
        {input("title_en", "Title (English)", 80)}
        {input("body_en", "Message (English)", 300, true)}
        <p className="-mt-2 text-xs text-ink-subtle tabular-nums">SMS: {sms(text.title_en, text.body_en).chars} characters · {sms(text.title_en, text.body_en).parts} SMS each</p>
        {input("title_sw", "Kichwa (Kiswahili)", 80)}
        {input("body_sw", "Ujumbe (Kiswahili)", 300, true)}
        <p className="-mt-2 text-xs text-ink-subtle tabular-nums">SMS: {sms(text.title_sw, text.body_sw).chars} characters · {sms(text.title_sw, text.body_sw).parts} SMS each</p>
        <Button type="submit" variant="primary" loading={busy} disabled={!ready}>
          Send to {people} {people === 1 ? "person" : "people"}
        </Button>
      </form>
    </Sheet>
  );
}

function Contacts({ siteId, withReauth }: TabProps) {
  const { notify } = useToast();
  const [editing, setEditing] = useState<Contact | "new" | null>(null);
  const [stopping, setStopping] = useState<Contact | null>(null);
  const { data, failed } = useLive(siteId, ["community_contacts"], async () =>
    must(
      await getSupabase()!
        .from("community_contacts")
        .select("id, full_name, phone_masked, locale, consent_source, consent_at, opted_out_at")
        .eq("site_id", siteId)
        .order("created_at", { ascending: false }),
    ) as Contact[],
  );

  async function optOut(c: Contact) {
    const { data: res, error } = await getSupabase()!.rpc("comms_contact_opt_out", { p_id: c.id });
    if (error || res !== "ok") return notify("error", resultMessage(error ? null : (res as string)));
    notify("success", "They will no longer receive messages.");
    setStopping(null);
  }

  return (
    <section className="flex flex-col gap-3" aria-labelledby="contacts-h">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="contacts-h" className="text-lg font-semibold text-ink">Community contacts</h2>
          <p className="text-sm text-ink-muted">People without an account who agreed to water service SMS. They can reply STOP (ACHA) at any time.</p>
        </div>
        <Button variant="secondary" onClick={() => setEditing("new")}>
          <UserPlus className="size-4" aria-hidden /> Add contact
        </Button>
      </div>
      {failed && <Failed what="community contacts" />}
      {!data && !failed && <Loading />}
      {data && data.length === 0 && <Empty icon={UsersRound} text="No community contacts yet. Add people who agreed to receive service SMS." />}
      {data && data.length > 0 && (
        <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
          {data.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink">{c.full_name ?? c.phone_masked}</p>
                <p className="text-sm text-ink-muted">
                  {c.full_name && `${c.phone_masked} · `}{c.locale === "sw" ? "Kiswahili" : "English"} · Consent: {c.consent_source}
                </p>
              </div>
              <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", c.opted_out_at ? "bg-off-soft text-off" : "bg-ok-soft text-ok")}>
                {c.opted_out_at ? `Opted out ${when(c.opted_out_at)}` : "Subscribed"}
              </span>
              <span className="flex gap-1">
                <Button variant="ghost" className="min-h-10 px-3" onClick={() => setEditing(c)} aria-label={`Edit ${c.full_name ?? c.phone_masked}`}>
                  <Pencil className="size-4" aria-hidden /> Edit
                </Button>
                {!c.opted_out_at && (
                  <Button variant="ghost" className="min-h-10 px-3" onClick={() => setStopping(c)} aria-label={`Stop messages to ${c.full_name ?? c.phone_masked}`}>
                    <Ban className="size-4" aria-hidden /> Stop messages
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      <ContactSheet siteId={siteId} contact={editing} onClose={() => setEditing(null)} withReauth={withReauth} />
      <Dialog open={!!stopping} onClose={() => setStopping(null)} title="Stop messages to this contact?"
        description="They will receive no more SMS from AquaSentinel. You can add them again only with new consent.">
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => setStopping(null)}>Cancel</Button>
          <Button variant="danger" onClick={() => stopping && void optOut(stopping)}>Stop messages</Button>
        </div>
      </Dialog>
    </section>
  );
}

function ContactSheet({ siteId, contact, onClose, withReauth }: { siteId: string; contact: Contact | "new" | null; onClose: () => void; withReauth: TabProps["withReauth"] }) {
  const { notify } = useToast();
  const existing = contact && contact !== "new" ? contact : null;
  const [form, setForm] = useState({ name: "", phone: "", locale: "sw", consent: "", agreed: false });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const key = contact === "new" ? "new" : existing?.id ?? null;
  if (key !== loadedFor) {
    setLoadedFor(key);
    setForm({ name: existing?.full_name ?? "", phone: "", locale: existing?.locale ?? "sw", consent: existing?.consent_source ?? "", agreed: false });
    setError(null);
  }

  async function save() {
    const phone = form.phone.trim() ? toE164(form.phone) : null;
    if (!existing && !phone) return setError(resultMessage("invalid_phone"));
    if (form.phone.trim() && !phone) return setError(resultMessage("invalid_phone"));
    if (!form.agreed) return setError("Confirm that the person agreed to receive these messages.");
    setBusy(true);
    setError(null);
    const { data, error: e } = await getSupabase()!.rpc("comms_contact_save", {
      p_id: existing?.id ?? null, p_site: siteId, p_name: form.name, p_phone: phone, p_locale: form.locale, p_consent_source: form.consent,
    });
    setBusy(false);
    const res = data as { ok?: boolean; error?: string } | null;
    if (res?.error === "reauth_required") return withReauth(() => void save());
    if (e || !res?.ok) return setError(resultMessage(e ? null : res?.error));
    notify("success", existing ? "Contact saved." : "Contact added.");
    onClose();
  }

  return (
    <Sheet open={contact !== null} onClose={onClose} title={existing ? "Edit contact" : "Add contact"}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }} noValidate>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold text-ink">Name <span className="font-normal text-ink-subtle">(optional)</span></span>
          <input className={field} maxLength={80} autoComplete="off" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold text-ink">Phone number{existing && <span className="font-normal text-ink-subtle"> (leave empty to keep {existing.phone_masked})</span>}</span>
          <input className={field} type="tel" inputMode="tel" autoComplete="off" placeholder="+254 7xx xxx xxx" value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold text-ink">Language</span>
          <select className={field} value={form.locale} onChange={(e) => setForm({ ...form, locale: e.target.value })}>
            <option value="sw">Kiswahili</option>
            <option value="en">English</option>
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold text-ink">How did they agree?</span>
          <input className={field} maxLength={120} placeholder="e.g. Signed form at the water point" value={form.consent}
            onChange={(e) => setForm({ ...form, consent: e.target.value })} />
        </label>
        <label className="flex items-start gap-3 text-sm text-ink">
          <input type="checkbox" className="mt-0.5 size-4" checked={form.agreed} onChange={(e) => setForm({ ...form, agreed: e.target.checked })} />
          They agreed to receive water service SMS from AquaSentinel and know they can reply STOP (ACHA).
        </label>
        {error && <p className="rounded-xl bg-crit-soft p-3 text-sm font-medium text-crit" role="alert">{error}</p>}
        <Button type="submit" variant="dark" loading={busy}>{existing ? "Save contact" : "Add contact"}</Button>
      </form>
    </Sheet>
  );
}
