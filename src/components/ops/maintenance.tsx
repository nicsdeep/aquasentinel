"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { CalendarDays, CircleCheck, Pencil, Play, Plus, Wrench } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/eyebrow";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/lib/auth/session";
import { useWorkspacePreview } from "@/lib/auth/workspace-preview";
import { useAdminScope } from "@/lib/auth/admin-scope";
import { must, useLive } from "@/lib/comms/use-live";
import { getSupabase } from "@/lib/supabase/client";
import { cn } from "@/lib/cn";
import { useCanManage, useScopeSites, type ScopeSite } from "./use-scope-sites";

type TaskStatus = "planned" | "scheduled" | "in_progress" | "done" | "cancelled";
interface Task {
  id: string; site_id: string; site: string; asset_id: string | null; asset: string | null; title: string;
  kind: "inspection" | "service" | "cleaning" | "repair"; due_on: string; status: TaskStatus; assigned_to: string | null;
  technician: string | null; notes: string | null; incident_id: string | null; started_at: string | null; completed_at: string | null;
}
interface Repair {
  id: string; reference: string; site_id: string; site: string; title: string; status: string; detected_at: string;
  closed_at: string | null; action_taken: string | null; repair_cost_kes: number | null; technician: string | null;
}
interface Board { tasks: Task[]; repairs: Repair[]; technicians: { site_id: string; user_id: string; full_name: string }[] }

export const TASK_STATUS: Record<TaskStatus, { label: string; tone: "info" | "warn" | "ok" | "off" }> = {
  planned: { label: "Planned", tone: "off" },
  scheduled: { label: "Scheduled", tone: "info" },
  in_progress: { label: "In progress", tone: "warn" },
  done: { label: "Done", tone: "ok" },
  cancelled: { label: "Cancelled", tone: "off" },
};
const KINDS = { inspection: "Inspection", service: "Service", cleaning: "Cleaning", repair: "Repair" } as const;
const ERRORS: Record<string, string> = {
  not_authorised: "You cannot change this job.",
  title_required: "Describe the job in at least 3 characters.",
  due_required: "Choose a due date.",
  invalid_asset: "Choose an asset on this water system.",
  invalid_assignee: "Choose an active technician on this water system.",
  already_finished: "This job is already finished.",
  not_found: "This job no longer exists.",
};
const field = "mt-1 block w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-base";
const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); };
const day = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" });

/**
 * Maintenance (owner's brief 18 Dec 2026): planned work (schedule, assign, start, complete) and the repairs that come
 * from incidents, in one board; the history of finished work. Assigning notifies the technician through the one
 * notification engine. Live through Realtime; the database decides who may do what.
 */
export function Maintenance() {
  const { data: sites } = useScopeSites();
  const canManage = useCanManage();
  const session = useSession();
  const scope = useAdminScope();
  const { preview } = useWorkspacePreview();
  const { notify } = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tab = params.get("tab") === "history" ? "history" : "schedule";
  const siteParam = params.get("site");
  const ids = (sites ?? []).map((s) => s.id).filter((id) => !siteParam || id === siteParam);
  const key = ids.join(",");
  const { data, failed, reload } = useLive<Board>(ids.length === 1 ? ids[0] : null, ["maintenance_tasks", "incidents"], async () => {
    if (!key) return { tasks: [], repairs: [], technicians: [] };
    return must(await getSupabase()!.rpc("maintenance_board", { p_sites: key.split(",") })) as unknown as Board;
  }, key);
  const [editing, setEditing] = useState<Task | "new" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const me = session.status === "signed_in" ? session.user.id : null;
  const managed = (sites ?? []).filter((s) => canManage(s.id));

  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (v) next.set(k, v); else next.delete(k);
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  };

  async function setStatus(t: Task, status: "in_progress" | "done" | "cancelled") {
    setBusy(t.id + status);
    const { data: r, error } = await getSupabase()!.rpc("maintenance_set_status", { p_id: t.id, p_status: status, p_note: null });
    setBusy(null);
    if (error) return notify("error", "Could not reach the server. Try again.");
    if (r !== "ok") return notify("error", ERRORS[String(r)] ?? "The job was not updated.");
    notify("success", status === "in_progress" ? "Job started." : status === "done" ? "Job completed." : "Job cancelled.");
    void reload();
  }

  const actions = (t: Task, mine: boolean, manage: boolean) => (
    <span className="inline-flex flex-wrap justify-end gap-1">
      {(mine || manage) && t.status !== "in_progress" && (
        <Button variant="secondary" className="min-h-10 px-3" loading={busy === t.id + "in_progress"} onClick={() => void setStatus(t, "in_progress")}><Play className="size-4" aria-hidden />Start</Button>
      )}
      {(mine || manage) && (
        <Button variant="secondary" className="min-h-10 px-3" loading={busy === t.id + "done"} onClick={() => void setStatus(t, "done")}><CircleCheck className="size-4" aria-hidden />Complete</Button>
      )}
      {manage && (
        <button type="button" onClick={() => setEditing(t)} aria-label={`Edit ${t.title}`} className="grid size-10 place-items-center rounded-full text-ink-muted hover:bg-surface-muted hover:text-ink">
          <Pencil className="size-4" aria-hidden />
        </button>
      )}
    </span>
  );

  const open = (data?.tasks ?? []).filter((t) => t.status !== "done" && t.status !== "cancelled");
  const repairs = (data?.repairs ?? []).filter((r) => r.status !== "closed");
  const finished = [
    ...(data?.tasks ?? []).filter((t) => t.status === "done").map((t) => ({ id: t.id, when: t.completed_at!, title: t.title, what: t.asset ?? "", who: t.technician, site: t.site, href: null as string | null, cost: null as number | null })),
    ...(data?.repairs ?? []).filter((r) => r.status === "closed").map((r) => ({ id: r.id, when: r.closed_at!, title: `${r.reference}: ${r.title}`, what: r.action_taken ?? "", who: r.technician, site: r.site, href: `/alerts/${r.reference}`, cost: r.repair_cost_kes })),
  ].sort((a, b) => b.when.localeCompare(a.when));
  const multi = (sites?.length ?? 0) > 1;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>Operations</Eyebrow>
          <h1 className="type-h1 mt-2">Maintenance</h1>
        </div>
        {managed.length > 0 && <Button variant="primary" onClick={() => setEditing("new")}><Plus className="size-4" aria-hidden />Plan maintenance</Button>}
      </header>

      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-full bg-surface-muted p-1" role="tablist" aria-label="Maintenance">
          {(["schedule", "history"] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setParam("tab", t === "history" ? "history" : null)}
              className={cn("min-h-10 rounded-full px-5 text-sm font-medium", tab === t ? "bg-surface text-ink shadow-sm" : "text-ink-muted")}>
              {t === "schedule" ? `Schedule (${open.length + repairs.length})` : `History (${finished.length})`}
            </button>
          ))}
        </div>
        {multi && (
          <label>
            <span className="sr-only">Water system</span>
            <select className="min-h-11 rounded-xl border border-line bg-surface px-3 text-sm" value={siteParam ?? ""} onChange={(e) => setParam("site", e.target.value || null)}>
              <option value="">All water systems</option>
              {sites!.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        )}
      </div>

      {failed && !data ? (
        <p role="alert" className="rounded-2xl border border-line bg-surface p-5 text-sm text-ink-muted">
          Maintenance could not be loaded. <button onClick={() => void reload()} className="font-semibold text-accent hover:underline">Try again</button>
        </p>
      ) : !data ? (
        <div className="h-48 animate-pulse rounded-2xl bg-surface-muted" aria-label="Loading" />
      ) : tab === "schedule" ? (
        <div className="space-y-6">
          <section aria-label="Planned work" className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
            <h2 className="flex items-center gap-2 border-b border-line px-5 py-3 text-base font-semibold"><CalendarDays className="size-5 text-accent" aria-hidden />Planned work</h2>
            {open.length === 0 ? <p className="px-5 py-4 text-sm text-ink-muted">No planned work. Use Plan maintenance to schedule a check.</p> : (
              <table className="w-full text-sm">
                <thead><tr className="border-b border-line text-left text-xs text-ink-subtle">
                  <th className="px-5 py-2.5 font-medium">Task</th><th className="hidden px-2 py-2.5 font-medium md:table-cell">Asset</th>
                  <th className="px-2 py-2.5 font-medium">Due date</th><th className="hidden px-2 py-2.5 font-medium sm:table-cell">Technician</th>
                  <th className="px-2 py-2.5 font-medium">Status</th><th className="hidden px-3 py-2.5 text-right font-medium sm:table-cell"><span className="sr-only">Actions</span></th>
                </tr></thead>
                <tbody>
                  {open.map((t) => {
                    const mine = t.assigned_to === me && !preview && !scope.readOnly;
                    const manage = canManage(t.site_id);
                    const overdue = t.due_on < new Date().toISOString().slice(0, 10);
                    return (
                      <tr key={t.id} className="border-b border-line last:border-0">
                        <td className="px-5 py-3"><span className="font-medium text-ink">{t.title}</span><span className="block text-xs text-ink-muted">{KINDS[t.kind]}{multi ? ` · ${t.site}` : ""}</span>
                          <div className="mt-2 sm:hidden">{actions(t, mine, manage)}</div></td>
                        <td className="hidden px-2 py-3 text-ink-muted md:table-cell">{t.asset ?? "Whole system"}</td>
                        <td className={cn("px-2 py-3 tabular-nums", overdue ? "font-semibold text-crit" : "text-ink")}>{day(t.due_on)}{overdue && <span className="block text-xs font-medium">Overdue</span>}</td>
                        <td className="hidden px-2 py-3 text-ink-muted sm:table-cell">{t.technician ?? (t.assigned_to ? "Assigned" : "Not assigned")}</td>
                        <td className="px-2 py-3"><Badge tone={TASK_STATUS[t.status].tone}>{TASK_STATUS[t.status].label}</Badge></td>
                        <td className="hidden px-3 py-2 text-right sm:table-cell">{actions(t, mine, manage)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>

          <section aria-label="Repairs from incidents" className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
            <h2 className="flex items-center gap-2 border-b border-line px-5 py-3 text-base font-semibold"><Wrench className="size-5 text-accent" aria-hidden />Repairs from incidents</h2>
            {repairs.length === 0 ? <p className="px-5 py-4 text-sm text-ink-muted">No repair is waiting. Incidents that need a technician appear here.</p> : (
              <ul className="divide-y divide-line">
                {repairs.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm">
                    <Link href={`/alerts/${r.reference}`} className="min-w-0 flex-1 basis-56 font-medium text-ink hover:underline">{r.reference}: {r.title}</Link>
                    <span className="text-ink-muted">{r.technician ?? (r.status === "acknowledged" ? "Waiting for a technician" : "")}</span>
                    <Badge tone={r.status === "recovered" ? "ok" : r.status === "assigned" ? "warn" : "info"}>
                      {r.status === "recovered" ? "Water restored · to close" : r.status === "assigned" ? "Technician assigned" : "Acknowledged"}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : finished.length === 0 ? (
        <p className="rounded-2xl border border-line bg-surface p-5 text-sm text-ink-muted">No finished work yet.</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          {finished.map((f) => (
            <li key={f.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 px-5 py-3 text-sm">
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-ok" aria-hidden />
              <div className="min-w-0 flex-1 basis-56">
                {f.href ? <Link href={f.href} className="font-medium text-ink hover:underline">{f.title}</Link> : <span className="font-medium text-ink">{f.title}</span>}
                {f.what && <p className="text-ink-muted">{f.what}</p>}
              </div>
              <span className="text-ink-muted">{[f.who, multi ? f.site : null, f.cost != null ? `KSh ${f.cost.toLocaleString("en-KE")}` : null].filter(Boolean).join(" · ")}</span>
              <span className="tabular-nums text-ink-muted">{day(f.when)}</span>
            </li>
          ))}
        </ul>
      )}

      <Sheet open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? "Plan maintenance" : "Edit maintenance"}>
        {editing !== null && data && (
          <TaskForm key={editing === "new" ? "new" : editing.id} task={editing === "new" ? null : editing} sites={managed}
            defaultSite={siteParam ?? managed[0]?.id ?? ""} technicians={data.technicians}
            onCancelled={() => { if (editing !== "new") void setStatus(editing, "cancelled"); setEditing(null); }}
            onDone={() => { setEditing(null); void reload(); }} />
        )}
      </Sheet>
    </div>
  );
}

function TaskForm({ task, sites, defaultSite, technicians, onDone, onCancelled }: {
  task: Task | null; sites: ScopeSite[]; defaultSite: string; technicians: Board["technicians"]; onDone: () => void; onCancelled: () => void;
}) {
  const { notify } = useToast();
  const [site, setSite] = useState(task?.site_id ?? defaultSite);
  const [asset, setAsset] = useState(task?.asset_id ?? "");
  const [title, setTitle] = useState(task?.title ?? "");
  const [kind, setKind] = useState<Task["kind"]>(task?.kind ?? "inspection");
  const [due, setDue] = useState(() => task?.due_on ?? tomorrow());
  const [tech, setTech] = useState(task?.assigned_to ?? "");
  const [notes, setNotes] = useState(task?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data: assets } = useLive<{ id: string; name: string; details: { map_label?: string } | null }[]>(site || null, ["assets"], async () =>
    site ? must(await getSupabase()!.from("assets").select("id, name, details").eq("site_id", site).order("created_at")) as { id: string; name: string; details: { map_label?: string } | null }[] : []);

  async function save() {
    setBusy(true);
    setError(null);
    const { data, error: e } = await getSupabase()!.rpc("maintenance_save", {
      p_id: task?.id ?? null, p_site: site, p_asset: asset || null, p_title: title, p_kind: kind, p_due: due, p_assignee: tech || null, p_notes: notes || null,
    });
    setBusy(false);
    if (e) return setError("Could not reach the server. Check your connection and try again.");
    const result = (data as { result: string }).result;
    if (result !== "ok") return setError(ERRORS[result] ?? "The job was not saved.");
    notify("success", tech && tech !== task?.assigned_to ? "Saved. The technician has been notified." : "Saved.");
    onDone();
  }

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {!task && sites.length > 1 && (
        <label className="block text-sm font-medium">Water system
          <select className={field} value={site} onChange={(e) => { setSite(e.target.value); setAsset(""); setTech(""); }}>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        </label>
      )}
      <label className="block text-sm font-medium">Task<input className={field} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required placeholder="e.g. Pipeline inspection" /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm font-medium">Type
          <select className={field} value={kind} onChange={(e) => setKind(e.target.value as Task["kind"])}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
        <label className="block text-sm font-medium">Due date<input type="date" className={field} value={due} onChange={(e) => setDue(e.target.value)} required /></label>
      </div>
      <label className="block text-sm font-medium">Asset
        <select className={field} value={asset} onChange={(e) => setAsset(e.target.value)}>
          <option value="">Whole water system</option>
          {(assets ?? []).map((a) => <option key={a.id} value={a.id}>{a.details?.map_label ? `${a.details.map_label} · ${a.name}` : a.name}</option>)}
        </select>
      </label>
      <label className="block text-sm font-medium">Technician
        <select className={field} value={tech} onChange={(e) => setTech(e.target.value)}>
          <option value="">Not assigned yet</option>
          {technicians.filter((t) => t.site_id === site).map((t) => <option key={t.user_id} value={t.user_id}>{t.full_name}</option>)}
        </select>
      </label>
      <label className="block text-sm font-medium">Notes <span className="font-normal text-ink-subtle">(optional)</span>
        <textarea className={field} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
      </label>
      {error && <p className="text-sm font-medium text-crit" role="alert">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="dark" loading={busy}>{task ? "Save changes" : "Plan maintenance"}</Button>
        {task && <Button type="button" variant="ghost" onClick={onCancelled}>Cancel this job</Button>}
      </div>
    </form>
  );
}
