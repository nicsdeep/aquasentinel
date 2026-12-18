"use client";

import Link from "next/link";
import { useState } from "react";
import { Bell, ChevronRight, FileText, Pencil, ReceiptText, SlidersHorizontal } from "lucide-react";
import { ConfirmIdentity } from "@/components/auth/confirm-identity";
import { Panel } from "@/components/admin-dashboard/sections";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/eyebrow";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { useAdminScope } from "@/lib/auth/admin-scope";
import { useSession } from "@/lib/auth/session";
import { kes } from "@/lib/billing/format";
import { must, useLive } from "@/lib/comms/use-live";
import { getSupabase } from "@/lib/supabase/client";
import { useCanManage, useScopeSites } from "@/components/ops/use-scope-sites";
import { TariffForm, type Tariff } from "./billing";

interface Rule {
  id: string; site_id: string; name: string; explanation: string; metric: string | null; condition: string; threshold: number | null;
  sustain_minutes: number; severity: "warning" | "needs_attention"; enabled: boolean;
}
const UNIT: Record<string, string> = { tank_level: "%", flow_rate: "m³/h", outlet_flow: "m³/h", solar_power: "kW", battery_voltage: "V", pressure: "bar", source_level: "%" };
const WORD: Record<string, string> = {
  below: "Below", above: "Above", below_in_daylight: "Below, in daylight", pump_on_no_flow: "Flow below, while the pump runs",
  pump_on_low_flow: "Flow below, while the pump runs", flow_imbalance: "Intake and outlet differ by more than", no_data: "No readings for",
};
const ERRORS: Record<string, string> = {
  not_authorised: "Only the water system's administrators can change alert thresholds.",
  invalid_threshold: "Enter a threshold of 0 or more (storage up to 100%).",
  invalid_duration: "Enter a duration between 1 and 1,440 minutes.",
};
const field = "mt-1 block w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-base";

/**
 * Settings (owner's brief 18 Dec 2026): the water tariff, alert thresholds (recent code, audited with old and new
 * values), where notifications and message wording are managed, and Trust & legal. Each setting is changed where the
 * database allows it; everyone else sees it read-only.
 */
export function SettingsScreen() {
  const { data: sites } = useScopeSites();
  const canManage = useCanManage();
  const session = useSession();
  const scope = useAdminScope();
  const ids = (sites ?? []).map((s) => s.id);
  const key = ids.join(",");
  const provider = scope.category !== "county";
  const { data } = useLive<{ rules: Rule[]; tariffs: Tariff[] }>(ids.length === 1 ? ids[0] : null, ["tariffs", "alert_rules"], async () => {
    if (!key) return { rules: [], tariffs: [] };
    const db = getSupabase()!;
    const [r, t] = await Promise.all([
      db.from("alert_rules").select("id, site_id, name, explanation, metric, condition, threshold, sustain_minutes, severity, enabled").in("site_id", key.split(",")).order("name"),
      db.from("tariffs").select("site_id, price_per_m3, fixed_charge, effective_from").in("site_id", key.split(",")).order("effective_from", { ascending: false }),
    ]);
    return { rules: must(r) as Rule[], tariffs: must(t) as Tariff[] };
  }, key);
  const [rule, setRule] = useState<Rule | null>(null);
  const [tariff, setTariff] = useState(false);
  const managed = (sites ?? []).filter((s) => canManage(s.id));
  const multi = (sites?.length ?? 0) > 1;
  const admin = session.status === "signed_in" && !!session.profile?.isPlatformAdmin;
  const role = (siteId: string) => session.status === "signed_in" ? session.memberships.find((m) => m.siteId === siteId)?.role : undefined;
  const canTune = (siteId: string) => canManage(siteId) && role(siteId) !== "operator";

  return (
    <div className="space-y-6">
      <header>
        <Eyebrow>Administration</Eyebrow>
        <h1 className="type-h1 mt-2">Settings</h1>
      </header>

      {provider && (
        <Panel title="Water tariff" icon={ReceiptText} action={managed.length ? <Button variant="secondary" className="min-h-10" onClick={() => setTariff(true)}><Pencil className="size-4" aria-hidden />Change</Button> : undefined}>
          {!data ? <div className="h-10 animate-pulse rounded-xl bg-surface-muted" /> : (
            <ul className="divide-y divide-line text-sm">
              {(sites ?? []).map((s) => {
                const t = data.tariffs.find((x) => x.site_id === s.id);
                return (
                  <li key={s.id} className="flex flex-wrap justify-between gap-2 py-2">
                    <span>{s.name}</span>
                    <span className="tabular-nums">{t ? `${kes(t.price_per_m3)} per m³${Number(t.fixed_charge) ? ` + ${kes(t.fixed_charge)} a month` : ""}` : "Not set"}</span>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-2 text-xs text-ink-muted">A change applies to bills issued afterwards; issued bills keep their price.</p>
        </Panel>
      )}

      <Panel title="Alert thresholds" icon={SlidersHorizontal}>
        {!data ? <div className="h-24 animate-pulse rounded-xl bg-surface-muted" /> : data.rules.length === 0 ? <p className="text-sm text-ink-muted">No alert rules on these water systems.</p> : (
          <ul className="divide-y divide-line text-sm">
            {data.rules.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
                <span className="min-w-0 flex-1 basis-56">
                  <span className="font-medium text-ink">{r.name}</span>
                  <span className="block text-xs text-ink-muted">
                    {r.condition === "no_data" ? `${WORD.no_data} ${r.sustain_minutes} min` : `${WORD[r.condition] ?? r.condition} ${r.threshold ?? ""}${r.metric ? ` ${UNIT[r.metric] ?? ""}` : ""} for ${r.sustain_minutes} min`}
                    {multi ? ` · ${(sites ?? []).find((s) => s.id === r.site_id)?.name}` : ""}
                  </span>
                </span>
                <Badge tone={r.severity === "needs_attention" ? "crit" : "warn"}>{r.severity === "needs_attention" ? "Needs attention" : "Warning"}</Badge>
                {!r.enabled && <Badge tone="off">Off</Badge>}
                {canTune(r.site_id) && (
                  <button type="button" onClick={() => setRule(r)} aria-label={`Edit ${r.name}`} className="grid size-10 place-items-center rounded-full text-ink-muted hover:bg-surface-muted hover:text-ink">
                    <Pencil className="size-4" aria-hidden />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="Notifications" icon={Bell}>
          <ul className="space-y-2 text-sm text-ink-muted">
            <li>Who is told about each incident, and on which channel, follows the alert routing agreed for the platform.</li>
            <li>Turn phone notifications on or off from the bell at the top of the screen.</li>
          </ul>
          {admin && (
            <Link href="/communications/templates" className="mt-3 flex min-h-11 items-center gap-2 text-sm font-semibold text-accent hover:underline">Edit message wording (English and Kiswahili)<ChevronRight className="size-4" aria-hidden /></Link>
          )}
        </Panel>
        <Panel title="Trust & legal" icon={FileText}>
          <p className="text-sm text-ink-muted">Privacy, terms, cookies and security, in English and Kiswahili.</p>
          <Link href="/legal" className="mt-3 flex min-h-11 items-center gap-2 text-sm font-semibold text-accent hover:underline">Open Trust &amp; legal<ChevronRight className="size-4" aria-hidden /></Link>
        </Panel>
      </div>

      <Sheet open={!!rule} onClose={() => setRule(null)} title={rule ? `Edit: ${rule.name}` : "Edit alert"}>
        {rule && <RuleForm key={rule.id} rule={rule} onDone={() => setRule(null)} />}
      </Sheet>
      <Sheet open={tariff} onClose={() => setTariff(false)} title="Tariff">
        {tariff && data && <TariffForm sites={managed} tariffs={data.tariffs} defaultSite={managed[0]?.id ?? ""} onDone={() => setTariff(false)} />}
      </Sheet>
    </div>
  );
}

function RuleForm({ rule, onDone }: { rule: Rule; onDone: () => void }) {
  const { notify } = useToast();
  const [threshold, setThreshold] = useState(rule.threshold == null ? "" : String(rule.threshold));
  const [minutes, setMinutes] = useState(String(rule.sustain_minutes));
  const [enabled, setEnabled] = useState(rule.enabled);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reauth, setReauth] = useState(false);
  async function save() {
    setBusy(true);
    setError(null);
    const { data, error: e } = await getSupabase()!.rpc("alert_rule_set", {
      p_rule: rule.id, p_threshold: threshold === "" ? null : Number(threshold), p_sustain: Number(minutes), p_enabled: enabled,
    });
    setBusy(false);
    if (e) return setError("Could not reach the server. Try again.");
    if (data === "reauth_required") return setReauth(true);
    if (data !== "ok") return setError(ERRORS[String(data)] ?? "The threshold was not saved.");
    notify("success", "Alert threshold saved. The change is in the audit log.");
    onDone();
  }
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <p className="text-sm text-ink-muted">{rule.explanation}</p>
      {rule.threshold != null && (
        <label className="block text-sm font-medium">Threshold{rule.metric && UNIT[rule.metric] ? ` (${UNIT[rule.metric]})` : ""}
          <input className={field} type="number" step="any" min="0" max={rule.metric === "tank_level" ? 100 : undefined} value={threshold} onChange={(e) => setThreshold(e.target.value)} required />
        </label>
      )}
      <label className="block text-sm font-medium">For at least (minutes)
        <input className={field} type="number" min="1" max="1440" step="1" value={minutes} onChange={(e) => setMinutes(e.target.value)} required />
      </label>
      <label className="flex items-center gap-3 text-sm font-medium">
        <input type="checkbox" className="size-4" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        Alert is on
      </label>
      {!enabled && <p className="text-sm text-warn">With this alert off, this problem is not detected or reported to anyone.</p>}
      {error && <p className="text-sm font-medium text-crit" role="alert">{error}</p>}
      <Button type="submit" variant="dark" loading={busy}>Save threshold</Button>
      <ConfirmIdentity open={reauth} onClose={() => setReauth(false)} onConfirmed={() => { setReauth(false); void save(); }} />
    </form>
  );
}
