"use client";

import { useState } from "react";
import { NotepadText, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { AUDIENCE_LABEL, eventLabel, placeholders, renderSample, resultMessage, smsParts, type Audience } from "@/lib/comms/messages";
import { must, useLive } from "@/lib/comms/use-live";
import { getSupabase } from "@/lib/supabase/client";
import type { TabProps } from "./communications-screen";
import { Empty, Failed, field, Loading, when } from "./parts";

interface Template {
  event_type: string;
  audience: Audience;
  locale: "en" | "sw";
  title: string;
  body: string;
  channels: string[];
  description: string;
  updated_at: string;
}

const CHANNEL = { inapp: "In app", sms: "SMS", push: "Push" } as Record<string, string>;

/** The wording of every notification. Everyone can read it; only the platform administrator can change it. */
export function TemplatesTab({ siteId, platformAdmin, withReauth }: TabProps) {
  const [editing, setEditing] = useState<Template | null>(null);
  const { data, failed } = useLive(siteId, ["notification_templates"], async () =>
    must(
      await getSupabase()!
        .from("notification_templates")
        .select("event_type, audience, locale, title, body, channels, description, updated_at")
        .order("event_type").order("audience").order("locale"),
    ) as Template[],
  );

  if (failed) return <Failed what="message templates" />;
  if (!data) return <Loading />;
  if (!data.length) return <Empty icon={NotepadText} text="No templates." />;
  const groups = [...new Set(data.map((t) => t.event_type))];
  return (
    <div className="flex flex-col gap-4">
      {!platformAdmin && <p className="text-sm text-ink-muted">Only the platform administrator can change the wording.</p>}
      {groups.map((g) => {
        const list = data.filter((t) => t.event_type === g);
        return (
          <section key={g} className="rounded-2xl border border-line bg-surface" aria-label={eventLabel(g)}>
            <div className="border-b border-line px-4 py-3">
              <h2 className="font-semibold text-ink">{eventLabel(g)}</h2>
              <p className="text-sm text-ink-muted">{list[0].description}</p>
            </div>
            <ul className="divide-y divide-line">
              {list.map((t) => (
                <li key={`${t.audience}-${t.locale}`} className="flex flex-wrap items-start gap-x-4 gap-y-1 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-ink-subtle">
                      {AUDIENCE_LABEL[t.audience]} · {t.locale === "sw" ? "Kiswahili" : "English"} · {t.channels.map((c) => CHANNEL[c]).join(", ")}
                    </p>
                    <p className="mt-1 whitespace-pre-line break-words font-mono text-[13px] text-ink">{t.body}</p>
                  </div>
                  {platformAdmin && (
                    <Button variant="ghost" className="min-h-10 px-3" onClick={() => setEditing(t)}
                      aria-label={`Edit ${eventLabel(g)} for ${AUDIENCE_LABEL[t.audience]} in ${t.locale === "sw" ? "Kiswahili" : "English"}`}>
                      <Pencil className="size-4" aria-hidden /> Edit
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <Editor template={editing} onClose={() => setEditing(null)} withReauth={withReauth} />
    </div>
  );
}

function Editor({ template, onClose, withReauth }: { template: Template | null; onClose: () => void; withReauth: TabProps["withReauth"] }) {
  const { notify } = useToast();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [loadedFor, setLoadedFor] = useState<Template | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (template !== loadedFor) {
    setLoadedFor(template);
    setTitle(template?.title ?? "");
    setBody(template?.body ?? "");
    setError(null);
  }
  const allowed = template ? placeholders(`${template.title} ${template.body}`) : [];
  const unknown = placeholders(`${title} ${body}`).filter((p) => !allowed.includes(p));
  const preview = renderSample(body);
  const parts = smsParts(preview);

  async function save() {
    if (!template) return;
    if (unknown.length) return setError(`Unknown placeholders: ${unknown.map((p) => `{${p}}`).join(", ")}`);
    setBusy(true);
    setError(null);
    const { data, error: e } = await getSupabase()!.rpc("comms_template_save", {
      p_event_type: template.event_type, p_audience: template.audience, p_locale: template.locale, p_title: title, p_body: body,
    });
    setBusy(false);
    if (data === "reauth_required") return withReauth(() => void save());
    if (e || data !== "ok") return setError(resultMessage(e ? null : (data as string)));
    notify("success", "Template saved. New messages use it from now on.");
    onClose();
  }

  return (
    <Sheet open={!!template} onClose={onClose} title="Edit template">
      {template && (
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <p className="text-sm text-ink-muted">
            {eventLabel(template.event_type)} · {AUDIENCE_LABEL[template.audience]} · {template.locale === "sw" ? "Kiswahili" : "English"}
            {" · last changed "}{when(template.updated_at)}
          </p>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold text-ink">Title (in the app and push)</span>
            <input className={field} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold text-ink">Message</span>
            <textarea rows={6} maxLength={400} value={body} onChange={(e) => setBody(e.target.value)}
              className="block w-full rounded-xl border border-line bg-surface px-3 py-2 font-mono text-[13px]" />
          </label>
          {allowed.length > 0 && (
            <p className="text-xs text-ink-muted">Placeholders you can use: {allowed.map((p) => `{${p}}`).join(" ")}</p>
          )}
          <div className="rounded-2xl border border-line bg-surface-muted p-4">
            <p className="text-xs font-semibold text-ink-subtle">Preview with sample values</p>
            <p className="mt-1 whitespace-pre-line text-sm text-ink">{preview}</p>
            {template.channels.includes("sms") && <p className="mt-2 text-xs text-ink-subtle tabular-nums">{parts.chars} characters · {parts.parts} SMS</p>}
          </div>
          {error && <p className="rounded-xl bg-crit-soft p-3 text-sm font-medium text-crit" role="alert">{error}</p>}
          <Button type="submit" variant="dark" loading={busy} disabled={!title.trim() || !body.trim()}>Save template</Button>
        </form>
      )}
    </Sheet>
  );
}
