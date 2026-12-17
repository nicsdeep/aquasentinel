"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Factory, Pencil, Plus, RadioTower, Sun, Warehouse, Waves, type LucideIcon } from "lucide-react";
import { ConfirmIdentity } from "@/components/auth/confirm-identity";
import { InfrastructureMap, placeName } from "@/components/map/infrastructure-map";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/eyebrow";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { must, useLive } from "@/lib/comms/use-live";
import { getSupabase } from "@/lib/supabase/client";
import { useCanManage, useScopeSites, type ScopeSite } from "./use-scope-sites";

export const KIND: Record<string, { label: string; icon: LucideIcon }> = {
  intake_pump: { label: "Pump", icon: Factory },
  pipeline: { label: "Pipeline", icon: Waves },
  storage_tank: { label: "Storage tank", icon: Warehouse },
  solar_power: { label: "Solar power", icon: Sun },
  monitoring_unit: { label: "Monitoring unit", icon: RadioTower },
};
const CONDITION = { good: { label: "Good", tone: "ok" }, fair: { label: "Fair", tone: "warn" }, poor: { label: "Poor", tone: "crit" } } as const;
const field = "mt-1 block w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-base";
const ERRORS: Record<string, string> = {
  not_authorised: "You cannot edit infrastructure on this water system.",
  name_required: "Give the asset a name of 3 to 80 characters.",
  invalid_location: "Enter both coordinates: latitude −90 to 90, longitude −180 to 180.",
  not_found: "This asset no longer exists.",
};

export interface AssetRow {
  id: string;
  site_id: string;
  kind: string;
  name: string;
  latitude: number | null;
  longitude: number | null;
  route: unknown;
  is_surveyed: boolean;
  details: { map_label?: string; condition?: keyof typeof CONDITION; sensors?: unknown[] } | null;
}
interface Data {
  assets: AssetRow[];
  incidents: { id: string; reference: string; asset_id: string | null; title: string; severity: string }[];
  tasks: { asset_id: string | null; title: string; due_on: string }[];
}

/**
 * The infrastructure register (owner's brief 18 Dec 2026): every intake, pump, pipeline, tank, solar array and
 * monitoring unit in scope, with its condition, where it is (surveyed, illustrative or not recorded), its open alert
 * and its next maintenance; the shared map; add and edit for managers (recent code, audited).
 */
export function Infrastructure() {
  const { data: sites } = useScopeSites();
  const canManage = useCanManage();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const siteParam = params.get("site");
  const kind = params.get("kind") ?? "";
  const ids = (sites ?? []).map((s) => s.id).filter((id) => !siteParam || id === siteParam);
  const key = ids.join(",");
  const { data, failed, reload } = useLive<Data>(ids.length === 1 ? ids[0] : null, ["assets", "incidents", "maintenance_tasks"], async () => {
    if (!key) return { assets: [], incidents: [], tasks: [] };
    const db = getSupabase()!;
    const list = key.split(",");
    const [a, i, t] = await Promise.all([
      db.from("assets").select("id, site_id, kind, name, latitude, longitude, route, is_surveyed, details").in("site_id", list).order("created_at"),
      db.from("incidents").select("id, reference, asset_id, title, severity").in("site_id", list).in("status", ["open", "acknowledged", "assigned"]),
      db.from("maintenance_tasks").select("asset_id, title, due_on").in("site_id", list).in("status", ["planned", "scheduled", "in_progress"]).order("due_on"),
    ]);
    return { assets: must(a) as AssetRow[], incidents: must(i) as Data["incidents"], tasks: must(t) as Data["tasks"] };
  }, key);
  const [editing, setEditing] = useState<AssetRow | "new" | null>(null);

  const setParam = (k: string, v: string) => {
    const next = new URLSearchParams(params.toString());
    if (v) next.set(k, v); else next.delete(k);
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  };
  const siteName = (id: string) => sites?.find((s) => s.id === id)?.name ?? "";
  const rows = (data?.assets ?? []).filter((a) => !kind || a.kind === kind);
  const mapSite = ids.length === 1 ? sites?.find((s) => s.id === ids[0]) : undefined;
  const managedSites = (sites ?? []).filter((s) => canManage(s.id));

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>Operations</Eyebrow>
          <h1 className="type-h1 mt-2">Infrastructure</h1>
        </div>
        {managedSites.length > 0 && (
          <Button variant="primary" onClick={() => setEditing("new")}><Plus className="size-4" aria-hidden />Add asset</Button>
        )}
      </header>

      <div className="flex flex-wrap gap-3">
        {(sites?.length ?? 0) > 1 && (
          <label className="text-sm font-medium">
            <span className="sr-only">Water system</span>
            <select className="min-h-11 rounded-xl border border-line bg-surface px-3 text-sm" value={siteParam ?? ""} onChange={(e) => setParam("site", e.target.value)}>
              <option value="">All water systems</option>
              {sites!.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        )}
        <label className="text-sm font-medium">
          <span className="sr-only">Type</span>
          <select className="min-h-11 rounded-xl border border-line bg-surface px-3 text-sm" value={kind} onChange={(e) => setParam("kind", e.target.value)}>
            <option value="">All types</option>
            {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </label>
      </div>

      {mapSite?.latitude != null && mapSite.longitude != null && (
        <InfrastructureMap siteIds={[mapSite.id]} detailed className="h-80 sm:h-[26rem]" label={`${mapSite.name} infrastructure map`}
          place={{ name: placeName(mapSite.location), lat: mapSite.latitude, lng: mapSite.longitude }} />
      )}

      {failed && !data ? (
        <p role="alert" className="rounded-2xl border border-line bg-surface p-5 text-sm text-ink-muted">
          Infrastructure could not be loaded. <button onClick={() => void reload()} className="font-semibold text-accent hover:underline">Try again</button>
        </p>
      ) : !data ? (
        <div className="h-48 animate-pulse rounded-2xl bg-surface-muted" aria-label="Loading" />
      ) : rows.length === 0 ? (
        <p className="rounded-2xl border border-line bg-surface p-5 text-sm text-ink-muted">No infrastructure is recorded{kind ? " of this type" : ""} yet.</p>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink-subtle">
                <th className="px-5 py-3 font-medium">Asset</th>
                <th className="hidden px-2 py-3 font-medium md:table-cell">Location</th>
                <th className="hidden px-2 py-3 font-medium sm:table-cell">Condition</th>
                <th className="px-2 py-3 font-medium">Status</th>
                <th className="hidden px-2 py-3 font-medium lg:table-cell">Next maintenance</th>
                <th className="w-12" />
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => {
                const k = KIND[a.kind] ?? KIND.monitoring_unit;
                const Icon = k.icon;
                const alert = data.incidents.find((i) => i.asset_id === a.id);
                const task = data.tasks.find((t) => t.asset_id === a.id);
                const cond = a.details?.condition ? CONDITION[a.details.condition] : null;
                const located = a.latitude != null || a.route != null;
                return (
                  <tr key={a.id} className="border-b border-line last:border-0">
                    <td className="px-5 py-3">
                      <span className="flex items-center gap-3">
                        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-info-soft text-accent"><Icon className="size-4" aria-hidden /></span>
                        <span className="min-w-0">
                          <span className="block font-semibold text-ink">{a.details?.map_label ?? a.name}</span>
                          <span className="block text-xs text-ink-muted">{k.label}{a.details?.map_label ? ` · ${a.name}` : ""}{(sites?.length ?? 0) > 1 ? ` · ${siteName(a.site_id)}` : ""}</span>
                        </span>
                      </span>
                    </td>
                    <td className="hidden px-2 py-3 text-ink-muted md:table-cell">
                      {!located ? "Not recorded" : a.is_surveyed ? "Surveyed" : "Illustrative"}
                      {a.latitude != null && <span className="block text-xs tabular-nums">{a.latitude.toFixed(4)}, {a.longitude!.toFixed(4)}</span>}
                    </td>
                    <td className="hidden px-2 py-3 sm:table-cell">{cond ? <Badge tone={cond.tone}>{cond.label}</Badge> : <span className="text-ink-subtle">Not assessed</span>}</td>
                    <td className="px-2 py-3">
                      {alert ? (
                        <Link href={`/alerts/${alert.reference}`} className="font-medium text-crit hover:underline">{alert.reference}: {alert.title}</Link>
                      ) : <span className="text-ink-muted">No open alert</span>}
                    </td>
                    <td className="hidden px-2 py-3 text-ink-muted lg:table-cell">
                      {task ? <Link href={`/maintenance?site=${a.site_id}`} className="hover:underline">{task.title} · {new Date(task.due_on).toLocaleDateString("en-KE", { day: "numeric", month: "short" })}</Link> : "None planned"}
                    </td>
                    <td className="pr-3">
                      {canManage(a.site_id) && (
                        <button type="button" onClick={() => setEditing(a)} aria-label={`Edit ${a.details?.map_label ?? a.name}`}
                          className="grid size-11 place-items-center rounded-full text-ink-muted hover:bg-surface-muted hover:text-ink">
                          <Pencil className="size-4" aria-hidden />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Sheet open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? "Add asset" : "Edit asset"}>
        {editing !== null && (
          <AssetForm key={editing === "new" ? "new" : editing.id} asset={editing === "new" ? null : editing}
            sites={managedSites} defaultSite={siteParam ?? managedSites[0]?.id ?? ""} onDone={() => { setEditing(null); void reload(); }} />
        )}
      </Sheet>
    </div>
  );
}

function AssetForm({ asset, sites, defaultSite, onDone }: { asset: AssetRow | null; sites: ScopeSite[]; defaultSite: string; onDone: () => void }) {
  const { notify } = useToast();
  const [site, setSite] = useState(asset?.site_id ?? defaultSite);
  const [kind, setKind] = useState(asset?.kind ?? "intake_pump");
  const [name, setName] = useState(asset?.name ?? "");
  const [lat, setLat] = useState(asset?.latitude?.toString() ?? "");
  const [lng, setLng] = useState(asset?.longitude?.toString() ?? "");
  const [surveyed, setSurveyed] = useState(asset?.is_surveyed ?? false);
  const [condition, setCondition] = useState<string>(asset?.details?.condition ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reauth, setReauth] = useState(false);

  async function save() {
    setBusy(true);
    setError(null);
    const { data, error: e } = await getSupabase()!.rpc("asset_save", {
      p_id: asset?.id ?? null, p_site: site, p_kind: kind, p_name: name,
      p_latitude: lat === "" ? null : Number(lat), p_longitude: lng === "" ? null : Number(lng), p_surveyed: surveyed, p_condition: condition || null,
    });
    setBusy(false);
    if (e) return setError("Could not reach the server. Check your connection and try again.");
    const result = (data as { result: string }).result;
    if (result === "reauth_required") return setReauth(true);
    if (result !== "ok") return setError(ERRORS[result] ?? "The asset was not saved.");
    notify("success", asset ? "Asset updated." : "Asset added.");
    onDone();
  }

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <ConfirmIdentity open={reauth} onClose={() => setReauth(false)} onConfirmed={() => { setReauth(false); void save(); }} />
      {!asset && sites.length > 1 && (
        <label className="block text-sm font-medium">Water system
          <select className={field} value={site} onChange={(e) => setSite(e.target.value)}>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        </label>
      )}
      <label className="block text-sm font-medium">Type
        <select className={field} value={kind} onChange={(e) => setKind(e.target.value)}>
          {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
      </label>
      <label className="block text-sm font-medium">Name<input className={field} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required placeholder="e.g. Upper Ngomano water kiosk tank" /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm font-medium">Latitude <span className="font-normal text-ink-subtle">(optional)</span><input className={field} inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} /></label>
        <label className="block text-sm font-medium">Longitude <span className="font-normal text-ink-subtle">(optional)</span><input className={field} inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)} /></label>
      </div>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" className="size-5" checked={surveyed} onChange={(e) => setSurveyed(e.target.checked)} />
        These coordinates were measured at the asset (GPS or survey)
      </label>
      <label className="block text-sm font-medium">Condition
        <select className={field} value={condition} onChange={(e) => setCondition(e.target.value)}>
          <option value="">Not assessed</option><option value="good">Good</option><option value="fair">Fair</option><option value="poor">Poor</option>
        </select>
      </label>
      {error && <p className="text-sm font-medium text-crit" role="alert">{error}</p>}
      <Button type="submit" variant="dark" loading={busy}>{asset ? "Save changes" : "Add asset"}</Button>
    </form>
  );
}
