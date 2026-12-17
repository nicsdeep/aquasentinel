"use client";

import Link from "next/link";
import { useState } from "react";
import {
  Activity, BellRing, Camera, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, Clock, Droplets, Gauge, History,
  MapPin, MessageCircle, OctagonAlert, Phone, SignalHigh, TriangleAlert, Users, Warehouse, Zap, type LucideIcon,
} from "lucide-react";
import { card, panel, Panel } from "@/components/admin-dashboard/sections";
import { InfrastructureMap, placeName } from "@/components/map/infrastructure-map";
import { useAdminScope } from "@/lib/auth/admin-scope";
import { useSession } from "@/lib/auth/session";
import { useWorkspacePreview } from "@/lib/auth/workspace-preview";
import { must, useLive } from "@/lib/comms/use-live";
import { formatAge, formatSiteTime, secondsSince } from "@/lib/format";
import {
  SEVERITY, evidenceText, incidentHeadline, litresPerMinute, percentChange, responseStages, type IncidentPageData,
} from "@/lib/incidents";
import { getSupabase } from "@/lib/supabase/client";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/cn";
import { AutomatedActions } from "./automated-actions";
import { AddEvidence, EvidencePanel } from "./evidence-panel";
import { FlowChart } from "./flow-chart";
import { IncidentActions, type Technician } from "./incident-actions";
import { PumpRequest } from "./pump-request";
import { SiteSchematic } from "./site-schematic";
import { Timeline } from "./timeline";

const LIVE = ["incidents", "readings", "audit_log", "control_requests", "incident_evidence", "notifications", "sms_messages"];

/**
 * One incident, any kind (owner's mockup, 17 Dec 2026): status, estimated loss, readings against the normal level, the
 * flow chart, where it is, what was done automatically, the team, photos, who was told, and each response stage.
 * One read (`incident_detail`), live through Realtime. County oversight sees no names, photos or messages.
 */
export function IncidentPage({ reference }: { reference: string }) {
  const session = useSession();
  const scope = useAdminScope();
  const { preview } = useWorkspacePreview();
  const [siteId, setSiteId] = useState<string | null>(null);
  const { data, failed, reload } = useLive<{ d: IncidentPageData; technicians: Technician[] } | { missing: true }>(siteId, LIVE, async () => {
    const db = getSupabase()!;
    const d = must(await db.rpc("incident_detail", { p_reference: reference })) as unknown as IncidentPageData;
    if (d.error) return { missing: true };
    setSiteId(d.site.id);
    const techs = d.role === "operator" || d.role === "committee" || d.role === "admin"
      ? must(await db.from("site_members").select("user_id, profiles(full_name)").eq("site_id", d.site.id).eq("role", "technician"))
      : [];
    return {
      d,
      technicians: (techs as unknown as { user_id: string; profiles: { full_name: string } | null }[])
        .map((t) => ({ user_id: t.user_id, full_name: t.profiles?.full_name ?? "Technician" })),
    };
  });
  const now = useNow();

  if (session.status !== "signed_in") return null;
  if (failed && !data) {
    return (
      <div className={cn(panel, "max-w-xl")} role="alert">
        <p className="font-semibold text-ink">This incident could not be loaded.</p>
        <button onClick={() => void reload()} className="mt-2 min-h-11 text-sm font-semibold text-accent hover:underline">Try again</button>
      </div>
    );
  }
  if (!data) return <Skeleton />;
  if ("missing" in data) {
    return (
      <div className={cn(panel, "max-w-xl")}>
        <p className="font-semibold text-ink">Incident not found.</p>
        <p className="mt-1 text-sm text-ink-muted">It does not exist, or it belongs to a water system outside your access.</p>
        <Link href="/alerts" className="mt-3 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent hover:underline">
          <ChevronLeft className="size-4" aria-hidden /> Alerts &amp; incidents
        </Link>
      </div>
    );
  }

  const { d, technicians } = data;
  const i = d.incident;
  const tz = d.site.timezone;
  // View as County is a preview of the county's view: personal details are hidden there too.
  const personal = d.personal && scope.category !== "county";
  const readOnly = !!preview || scope.readOnly;
  const closed = i.status === "closed";
  // Restored or closed: the danger is over, so the page turns calm (the incident may still wait to be closed).
  const calm = closed || i.status === "recovered";
  const crit = i.severity === "needs_attention";
  const leak = d.rule.condition === "flow_imbalance";
  const head = incidentHeadline(d);
  const latest = Object.fromEntries(d.latest.map((l) => [l.metric, l]));
  const pumpOn = latest.pump_running ? latest.pump_running.value === 1 : null;
  const pressureDrop = percentChange(latest.pressure?.value, d.baseline?.pressure);
  const canAct = !!d.role && !readOnly;
  const canControl = canAct && (d.role === "operator" || d.role === "technician" || d.role === "admin");
  const stages = responseStages({ ...d, notifications: personal ? d.notifications : null });

  return (
    <div className="space-y-4">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-sm">
        <Link href="/alerts" className="inline-flex min-h-11 items-center gap-1 font-medium text-ink-muted hover:text-ink">
          <ChevronLeft className="size-4" aria-hidden /> Alerts &amp; incidents
        </Link>
        <ChevronRight className="size-4 text-ink-subtle" aria-hidden />
        <span aria-current="page" className="text-ink">Incident details</span>
      </nav>

      <header className={cn(card, "flex flex-wrap items-center gap-4 p-5", calm ? "border-ok/30 bg-ok-soft/40" : crit ? "border-crit/25 bg-crit-soft/70" : "border-warn/25 bg-warn-soft/70")}>
        <span className={cn("grid size-14 shrink-0 place-items-center rounded-2xl", calm ? "bg-ok-soft text-ok" : crit ? "bg-crit text-white" : "bg-warn text-white")}>
          {calm ? <CircleCheck className="size-7" aria-hidden /> : leak ? <Droplets className="size-7" aria-hidden /> : crit ? <OctagonAlert className="size-7" aria-hidden /> : <TriangleAlert className="size-7" aria-hidden />}
        </span>
        <div className="min-w-0 flex-1 basis-64">
          <h1 className={cn("font-serif text-[clamp(26px,3vw,38px)] leading-tight tracking-[-0.01em]", calm ? "text-ink" : crit ? "text-crit" : "text-warn")}>
            {i.title}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {i.reference} · {d.asset?.name ?? d.site.name} · Detected {formatAge(secondsSince(i.detected_at, now))} ({formatSiteTime(i.detected_at, tz)})
          </p>
        </div>
        <span className={cn("inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold",
          closed ? "bg-ok-soft text-ok" : i.status === "recovered" ? "bg-ok-soft text-ok" : crit ? "bg-crit text-white" : "bg-warn text-white")}>
          <span aria-hidden className={cn("size-2 rounded-full", closed || i.status === "recovered" ? "bg-ok" : "bg-white")} />
          {closed ? "Resolved" : i.status === "recovered" ? "Water restored" : "Active"}
        </span>
      </header>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <div className="grid gap-3 min-[420px]:grid-cols-2 md:grid-cols-[1.3fr_1.3fr_0.9fr]">
            <Tile icon={calm ? CircleCheck : CircleAlert} tone={calm ? "ok" : crit ? "crit" : "warn"} label="Incident status" value={head.label} sub={head.line} />
            <Tile icon={Droplets} tone="info" label="Water loss (estimated)"
              value={d.water_loss_litres != null ? `≈ ${d.water_loss_litres.toLocaleString("en-KE")} L` : leak ? "Not enough readings" : "Not estimated"}
              sub={d.water_loss_litres != null ? `since ${clock(i.detected_at, tz)} · pumped minus arrived` : leak ? undefined : "Only for suspected leaks"} />
            <Tile icon={SignalHigh} tone={crit ? "crit" : "warn"} label="Priority" value={crit ? "High" : "Medium"} sub={SEVERITY[i.severity].label} />
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Reading icon={Activity} label="Inlet flow" m3h={latest.flow_rate?.value} />
            <Reading icon={Activity} label="Outlet flow" m3h={latest.outlet_flow?.value} warn={leak && !closed} />
            <ReadingBox icon={Gauge} label="Pressure"
              value={latest.pressure ? `${latest.pressure.value.toFixed(1)} bar` : "Not measured"}
              change={pressureDrop} />
            <ReadingBox icon={Warehouse} label="Tank level" value={latest.tank_level ? `${Math.round(latest.tank_level.value)}%` : "No reading"} />
          </div>
          <Panel title="Where it is" icon={MapPin}>
            {d.site.latitude != null && d.site.longitude != null ? (
              <InfrastructureMap siteIds={[d.site.id]} detailed className="h-[22rem] sm:h-[28rem]" label={`${d.site.name} map`}
                place={{ name: placeName(d.site.location), lat: d.site.latitude, lng: d.site.longitude }} />
            ) : (
              <>
                <SiteSchematic assets={d.assets} affectedId={d.asset?.id ?? null} active={!closed && i.status !== "recovered"} pumpOn={pumpOn} />
                <p className="mt-4 rounded-xl bg-surface-muted px-3 py-2.5 text-sm text-ink-muted">
                  No map location is recorded for {d.site.name} yet{scope.category === "super" ? "; record one from the Dashboard's coverage map" : ""}.
                </p>
              </>
            )}
          </Panel>
          <Panel title="Flow rate (L/min), real time" icon={SignalHigh}>
            <FlowChart series={d.series} detectedAt={i.detected_at} timezone={tz} />
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Panel title="Why this alert" icon={CircleAlert}>
          <p className="text-sm text-ink">{evidenceText(i.evidence)}</p>
          {d.rule.explanation && <p className="mt-2 text-sm text-ink-muted">{d.rule.explanation}</p>}
          <dl className="mt-3 space-y-2 text-sm">
            {d.rule.suspected_cause && <div><dt className="font-semibold text-ink">Suspected cause</dt><dd className="text-ink-muted">{d.rule.suspected_cause}</dd></div>}
            {d.rule.recommended_action && <div><dt className="font-semibold text-ink">Recommended action</dt><dd className="text-ink-muted">{d.rule.recommended_action}</dd></div>}
            {i.diagnosis && <div><dt className="font-semibold text-ink">Findings ({i.diagnosis_status === "confirmed" ? "confirmed" : "suspected"})</dt><dd className="text-ink-muted">{i.diagnosis}</dd></div>}
            {i.action_taken && <div><dt className="font-semibold text-ink">Repair done</dt><dd className="text-ink-muted">{i.action_taken}</dd></div>}
            {i.close_reason && <div><dt className="font-semibold text-ink">Closing note</dt><dd className="text-ink-muted">{i.close_reason}</dd></div>}
          </dl>
          <p className="mt-3 text-xs text-ink-subtle">A suspected cause is not a diagnosis until a technician inspects it.{d.site.is_simulated ? " Readings on this water system are simulated." : ""}</p>
        </Panel>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Panel title="Automated actions" icon={Zap}>
          <AutomatedActions d={d} />
        </Panel>
        <Panel title="Response team" icon={Users}>
          {personal ? <Team d={d} canMessage={canAct} /> : <p className="text-sm text-ink-muted">{i.assigned_at ? "A technician is assigned." : "No technician assigned yet."} Names are not shown in county oversight.</p>}
        </Panel>
        <Panel title="Evidence" icon={Camera}>
          {personal ? <EvidencePanel photos={d.evidence} timezone={tz} /> : <p className="text-sm text-ink-muted">Photos are shared with the water system&apos;s team and its operators only.</p>}
        </Panel>
        <Panel title="Notifications" icon={BellRing}>
          {personal && d.notifications ? <Notified n={d.notifications} tz={tz} /> : <p className="text-sm text-ink-muted">{personal ? "Nobody has been notified yet." : "Message details are not shown in county oversight."}</p>}
        </Panel>
      </div>

      <div className="space-y-4">
        <section aria-labelledby="stages" className={cn(panel, "min-w-0")}>
          <h2 id="stages" className="flex items-center gap-2 text-base font-semibold text-ink"><Clock className="size-5 text-accent" aria-hidden /> Incident timeline</h2>
          <ol className="mt-4 grid grid-cols-2 gap-x-2 gap-y-4 sm:grid-cols-4 lg:flex lg:gap-0">
            {stages.map((s, idx) => (
              <li key={s.key} className="relative flex flex-col items-center text-center lg:flex-1">
                {idx > 0 && <span aria-hidden className={cn("absolute right-1/2 top-[11px] hidden h-0.5 w-full lg:block", s.state === "done" ? "bg-ok" : "bg-line")} />}
                <span className={cn("relative grid size-6 place-items-center rounded-full border-2",
                  s.state === "done" ? "border-ok bg-ok text-white" : s.state === "current" ? "border-crit bg-surface" : "border-line bg-surface")}>
                  {s.state === "done" ? <CircleCheck className="size-4" aria-hidden /> : s.state === "current" ? <span className="size-2.5 rounded-full bg-crit" aria-hidden /> : null}
                </span>
                <span className={cn("mt-1.5 text-xs font-semibold leading-tight", s.state === "current" ? "text-crit" : s.state === "done" ? "text-ink" : "text-ink-subtle")}>{s.label}</span>
                <span className="text-xs tabular-nums text-ink-muted">{s.at ? clock(s.at, tz) : s.note ?? (s.state === "skipped" ? "Not needed" : "–")}</span>
                <span className="sr-only">{s.state === "done" ? "done" : s.state === "current" ? "current stage" : "not yet"}</span>
              </li>
            ))}
          </ol>
        </section>
        {canAct ? (
          <div className={cn(panel, "flex flex-wrap items-center justify-end gap-3")}>
            <p className="mr-auto text-sm text-ink-muted">{closed ? `${i.reference} is closed; photos can still be added.` : `Next step for ${i.reference}`}</p>
            <IncidentActions incident={i} role={d.role!} userId={session.user.id} technicians={technicians} onDone={() => void reload()}
              extra={<>
                {/* One journey: stop (or restart) the pump from the incident itself, so no water is wasted. */}
                {canControl && !closed && (
                  <PumpRequest siteId={d.site.id} incidentId={i.id} pumpOn={pumpOn} onDone={() => void reload()}
                    waiting={d.controls.some((c) => c.status === "awaiting_controller")}
                    blocked={leak && !i.action_taken && i.status !== "recovered" ? "Record the repair before asking to restart the pump." : null} />
                )}
                <AddEvidence incidentId={i.id} siteId={d.site.id} disabled={readOnly} onDone={() => void reload()} />
              </>} />
          </div>
        ) : readOnly ? (
          <p className={cn(panel, "text-sm text-ink-muted")}>Preview: actions are off.</p>
        ) : null}
      </div>

      <Panel title="History" icon={History}>
        <div className="pl-2"><Timeline entries={d.timeline} timezone={tz} /></div>
      </Panel>
    </div>
  );
}

function Tile({ icon: Icon, tone, label, value, sub }: { icon: LucideIcon; tone: "ok" | "warn" | "crit" | "info"; label: string; value: string; sub?: string }) {
  const text = { ok: "text-ok", warn: "text-warn", crit: "text-crit", info: "text-accent" }[tone];
  return (
    <div className={cn(panel, "flex min-w-0 items-start gap-3 p-4")}>
      <Icon className={cn("mt-0.5 size-7 shrink-0", text)} aria-hidden />
      <div className="min-w-0">
        <p className="text-sm font-medium text-ink">{label}</p>
        <p className={cn("text-lg font-semibold leading-tight tabular-nums", tone === "info" ? "text-ink" : text)}>{value}</p>
        {sub && <p className="mt-0.5 text-xs text-ink-muted">{sub}</p>}
      </div>
    </div>
  );
}

function Reading({ icon, label, m3h, warn = false }: { icon: LucideIcon; label: string; m3h?: number; warn?: boolean }) {
  return <ReadingBox icon={icon} label={label} value={m3h == null ? "Not measured" : `${litresPerMinute(m3h)} L/min`} warn={warn} />;
}

function ReadingBox({ icon: Icon, label, value, change, warn = false }: { icon: LucideIcon; label: string; value: string; change?: number | null; warn?: boolean }) {
  return (
    <div className={cn(panel, "min-w-0 p-4")}>
      <p className="flex items-center gap-2 text-sm font-medium text-ink">
        <Icon className={cn("size-5 shrink-0", warn ? "text-crit" : "text-accent")} aria-hidden /> {label}
      </p>
      <div className="mt-1 min-w-0">
        <p className="flex flex-wrap items-baseline gap-x-2 text-lg font-semibold tabular-nums text-ink">
          {value}
          {change != null && change !== 0 && (
            <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", change < -15 ? "bg-crit-soft text-crit" : "bg-surface-muted text-ink-muted")}>
              {change > 0 ? "+" : "−"}{Math.abs(change)}%<span className="sr-only"> against the normal level before the alert</span>
            </span>
          )}
        </p>
      </div>
    </div>
  );
}

function Team({ d, canMessage }: { d: IncidentPageData; canMessage: boolean }) {
  const i = d.incident;
  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-info-soft text-sm font-semibold text-accent" aria-hidden>
          {(i.assignee ?? "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-ink">{i.assignee ?? "No technician assigned yet"}</p>
          {i.assignee && <p className="text-ink-muted">Technician · assigned {formatSiteTime(i.assigned_at!, d.site.timezone)}</p>}
        </div>
      </div>
      <div className="flex items-start gap-3 border-t border-line pt-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-muted text-ink-muted" aria-hidden><Users className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-ink">Support team</p>
          <p className="text-ink-muted">{d.site.name} operators and committee</p>
        </div>
      </div>
      {canMessage && (
        <Link href="/communications" className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-accent hover:underline">
          <MessageCircle className="size-4" aria-hidden /> Messages and replies
        </Link>
      )}
      <p className="flex items-center gap-1.5 text-xs text-ink-subtle"><Phone className="size-3.5" aria-hidden /> Calls are made from your own phone; numbers stay in Users.</p>
    </div>
  );
}

function Notified({ n, tz }: { n: NonNullable<IncidentPageData["notifications"]>; tz: string }) {
  const smsTotal = n.sms.delivered + n.sms.sent + n.sms.queued + n.sms.failed;
  return (
    <ul className="space-y-3 text-sm">
      <li>
        <p className="font-semibold text-ink">Team alert (in the app)</p>
        <p className="text-ink-muted">
          {n.people} {n.people === 1 ? "person" : "people"}{n.first_at ? ` · from ${formatSiteTime(n.first_at, tz)}` : ""} · read {n.read} · acknowledged {n.acknowledged}
        </p>
      </li>
      <li>
        <p className="font-semibold text-ink">SMS</p>
        <p className="text-ink-muted">
          {smsTotal === 0 ? "No SMS for this incident." : [
            n.sms.delivered ? `${n.sms.delivered} delivered` : null,
            n.sms.sent ? `${n.sms.sent} sent, no delivery report yet` : null,
            n.sms.queued ? `${n.sms.queued} waiting to send` : null,
            n.sms.failed ? `${n.sms.failed} failed` : null,
          ].filter(Boolean).join(" · ")}
        </p>
        <p className="text-xs text-ink-subtle">&ldquo;Delivered&rdquo; only when the SMS provider confirms it.</p>
      </li>
      {n.contacts > 0 && (
        <li>
          <p className="font-semibold text-ink">Community contacts</p>
          <p className="text-ink-muted">{n.contacts} told about the service</p>
        </li>
      )}
      <li>
        <Link href="/communications/sent" className="inline-flex min-h-11 items-center gap-1 font-semibold text-accent hover:underline">
          Sent messages <ChevronRight className="size-4" aria-hidden />
        </Link>
      </li>
    </ul>
  );
}

function Skeleton() {
  return (
    <div className="space-y-4" aria-label="Loading">
      <div className="h-24 animate-pulse rounded-3xl bg-surface-muted" />
      <div className="grid gap-4 xl:grid-cols-2"><div className="h-80 animate-pulse rounded-3xl bg-surface-muted" /><div className="h-80 animate-pulse rounded-3xl bg-surface-muted" /></div>
    </div>
  );
}

/** Time of day at the water system (e.g. 15:14). */
function clock(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone }).format(new Date(iso));
}
