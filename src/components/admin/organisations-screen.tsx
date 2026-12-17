"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, ChevronRight, Plus, RefreshCw, UserRound } from "lucide-react";
import { ConfirmIdentity } from "@/components/auth/confirm-identity";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/lib/auth/session";
import { must, useLive } from "@/lib/comms/use-live";
import { getSupabase } from "@/lib/supabase/client";
import { cn } from "@/lib/cn";

type Kind = "county" | "company" | "committee";
interface OrgRow {
  id: string;
  kind: Kind;
  name: string;
  county_name: string | null;
  is_simulated: boolean;
  site_count: number;
}
interface Data {
  orgs: OrgRow[];
  counties: { id: string; name: string }[];
  sites: { id: string; name: string; location: string }[];
}

const KIND_LABEL: Record<Kind, string> = { county: "County", company: "Water company", committee: "Water committee" };
const GROUPS: { kind: Kind; title: string; hint: string }[] = [
  { kind: "county", title: "Counties", hint: "Oversight only: water systems' status, no customer or personal records." },
  { kind: "company", title: "Water companies", hint: "Operate the water systems linked to them." },
  { kind: "committee", title: "Water committees", hint: "Manage their community's water systems." },
];
const ERRORS: Record<string, string> = {
  not_authorised: "Only the Super administrator can change organisations.",
  invalid_name: "Enter a name of 2 to 120 characters.",
  invalid_county: "Choose a county from the list.",
  duplicate: "An organisation of this kind already has that name.",
  not_found: "That record no longer exists. The list has been refreshed.",
};
const field = "mt-1 block w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-base";

/**
 * Organisations (Unified administration, 17 Dec 2026): counties, water companies and water committees, the water
 * systems linked to each and their administrators. Super administrator only; every change needs a recent code and is
 * audited by the database. Links and administrators end softly (history kept, nothing deleted).
 */
export function OrganisationsScreen() {
  const session = useSession();
  const router = useRouter();
  const allowed = session.status === "signed_in" && !!session.profile?.isPlatformAdmin;
  useEffect(() => {
    if (session.status === "signed_in" && !allowed) router.replace("/dashboard");
  }, [session.status, allowed, router]);
  if (!allowed) return null;
  return <Organisations />;
}

function Organisations() {
  const [editing, setEditing] = useState<OrgRow | "new" | null>(null);
  const [retry, setRetry] = useState<(() => void) | null>(null);
  const { data, failed, reload } = useLive<Data>(null, ["organisations", "organisation_sites", "organisation_members"], async () => {
    const db = getSupabase()!;
    const [orgs, sites] = await Promise.all([db.rpc("admin_scopes"), db.rpc("scope_sites", { p_org: null })]);
    const rows = must<OrgRow[]>(orgs);
    return {
      orgs: rows,
      counties: rows.filter((o) => o.kind === "county").map(({ id, name }) => ({ id, name })),
      sites: must<Data["sites"]>(sites),
    };
  });
  const current = editing && editing !== "new" ? (data?.orgs.find((o) => o.id === editing.id) ?? editing) : editing;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <ConfirmIdentity open={retry !== null} onClose={() => setRetry(null)} onConfirmed={() => { const again = retry; setRetry(null); again?.(); }} />
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1">
          <h1 className="font-serif text-[clamp(30px,3.4vw,44px)] leading-[1.05] tracking-[-0.02em] text-ink">Organisations</h1>
          <p className="mt-2 text-sm text-ink-muted">Who oversees and runs each water system. Access follows these links, enforced by the database.</p>
        </div>
        <Button variant="primary" onClick={() => setEditing("new")}>
          <Plus className="size-4" aria-hidden /> Add organisation
        </Button>
      </div>

      {failed && !data && (
        <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center" role="alert">
          <p className="flex-1 text-sm font-medium text-crit">Organisations could not load. Check your connection.</p>
          <Button variant="secondary" onClick={() => void reload()}><RefreshCw className="size-4" aria-hidden /> Try again</Button>
        </Card>
      )}
      {!data && !failed && <div className="h-48 animate-pulse rounded-3xl bg-surface-muted" aria-label="Loading" />}

      {data && GROUPS.map((g) => {
        const rows = data.orgs.filter((o) => o.kind === g.kind);
        return (
          <section key={g.kind} aria-labelledby={`g-${g.kind}`} className="rounded-3xl border border-line bg-surface p-5 shadow-card md:p-6">
            <h2 id={`g-${g.kind}`} className="text-lg font-semibold text-ink">{g.title} <span className="font-normal text-ink-muted">· {rows.length}</span></h2>
            <p className="mt-1 text-sm text-ink-muted">{g.hint}</p>
            {rows.length === 0 ? (
              <p className="mt-3 text-sm text-ink-subtle">None yet.</p>
            ) : (
              <ul className="mt-3 divide-y divide-line">
                {rows.map((o) => (
                  <li key={o.id}>
                    <button type="button" onClick={() => setEditing(o)} className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-surface-muted">
                      <Building2 className="size-5 shrink-0 text-accent" aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-ink">{o.name}</span>
                        <span className="block truncate text-sm text-ink-muted">
                          {o.county_name ? `${o.county_name} · ` : ""}{o.site_count} {o.site_count === 1 ? "water system" : "water systems"}
                        </span>
                      </span>
                      <ChevronRight className="size-5 shrink-0 text-ink-subtle" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}

      <Sheet open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? "Add organisation" : (current && current !== "new" ? current.name : "")}>
        {data && editing !== null && (
          <OrgDrawer
            key={editing === "new" ? "new" : editing.id}
            org={current === "new" ? null : current}
            data={data}
            onReauth={(again) => setRetry(() => again)}
            onSaved={(o) => { void reload(); setEditing(o); }}
          />
        )}
      </Sheet>
    </div>
  );
}

interface Member { user_id: string; full_name: string; account_status: string }
interface Person { user_id: string; full_name: string; account_status: string }

function OrgDrawer({ org, data, onReauth, onSaved }: {
  org: OrgRow | null;
  data: Data;
  onReauth: (again: () => void) => void;
  onSaved: (o: OrgRow) => void;
}) {
  const { notify } = useToast();
  const [kind, setKind] = useState<Kind>(org?.kind ?? "committee");
  const [name, setName] = useState(org?.name ?? "");
  const [county, setCounty] = useState<string>(data.counties.find((c) => c.name === org?.county_name)?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const orgId = org?.id ?? null;

  const links = useLive<{ sites: string[]; members: Member[]; people: Person[] }>(null, ["organisation_sites", "organisation_members"], async () => {
    if (!orgId) return { sites: [], members: [], people: [] };
    const db = getSupabase()!;
    const [linked, members, ...people] = await Promise.all([
      db.from("organisation_sites").select("site_id").eq("organisation_id", orgId).is("ended_at", null),
      db.rpc("admin_org_members", { p_org: orgId }),
      ...data.sites.map((s) => db.rpc("admin_list_users", { p_site: s.id })),
    ]);
    const everyone = new Map<string, Person>();
    for (const r of people) for (const p of must<Person[]>(r)) if (p.account_status !== "deleted") everyone.set(p.user_id, p);
    return {
      sites: must<{ site_id: string }[]>(linked).map((r) => r.site_id),
      members: must<Member[]>(members),
      people: [...everyone.values()].sort((a, b) => a.full_name.localeCompare(b.full_name)),
    };
  });

  async function run(fn: string, args: Record<string, unknown>, again: () => void): Promise<unknown | null> {
    setBusy(true);
    setError(null);
    const { data: result, error: e } = await getSupabase()!.rpc(fn, args);
    setBusy(false);
    if (e) {
      setError("Could not reach the server. Check your connection and try again.");
      return null;
    }
    const code = typeof result === "string" ? result : (result as { ok: boolean; error?: string }).ok ? "ok" : (result as { error: string }).error;
    if (code === "reauth_required") {
      onReauth(again);
      return null;
    }
    if (code !== "ok") {
      setError(ERRORS[code] ?? "The change was not saved.");
      return null;
    }
    return result;
  }

  async function save() {
    const result = (await run("admin_org_save", { p_id: orgId, p_kind: kind, p_name: name, p_county: kind === "county" || !county ? null : county }, () => void save())) as { id: string } | null;
    if (!result) return;
    notify("success", orgId ? "Organisation saved." : "Organisation added. Now link its water systems and administrators.");
    onSaved({ id: result.id, kind, name: name.trim(), county_name: data.counties.find((c) => c.id === county)?.name ?? null, is_simulated: org?.is_simulated ?? false, site_count: org?.site_count ?? 0 });
  }

  async function link(site: string, linked: boolean) {
    if (!orgId) return;
    if (await run("admin_org_link_site", { p_org: orgId, p_site: site, p_linked: linked }, () => void link(site, linked))) {
      notify("success", linked ? "Water system linked." : "Water system unlinked. History is kept.");
      void links.reload();
    }
  }

  async function member(user: string, add: boolean) {
    if (!orgId) return;
    if (await run("admin_org_member_set", { p_org: orgId, p_user: user, p_member: add }, () => void member(user, add))) {
      notify("success", add ? "Administrator added." : "Administrator removed. History is kept.");
      void links.reload();
    }
  }

  const memberIds = new Set(links.data?.members.map((m) => m.user_id));
  const [pick, setPick] = useState("");

  return (
    <div className="space-y-6">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <fieldset disabled={!!org}>
          <legend className="text-sm font-medium">Kind</legend>
          <div className="mt-1 grid grid-cols-3 gap-2">
            {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
              <label key={k} className={cn("flex min-h-11 cursor-pointer items-center justify-center rounded-xl border px-2 text-center text-sm",
                kind === k ? "border-accent bg-info-soft font-semibold" : "border-line", org && "cursor-default opacity-70")}>
                <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="sr-only" />
                {KIND_LABEL[k]}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="block text-sm font-medium">
          Name
          <input className={field} value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={120} autoComplete="organization" />
        </label>
        {kind !== "county" && (
          <label className="block text-sm font-medium">
            County <span className="font-normal text-ink-muted">(optional)</span>
            <select className={field} value={county} onChange={(e) => setCounty(e.target.value)}>
              <option value="">Not set</option>
              {data.counties.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        )}
        {error && <p className="text-sm font-medium text-crit" role="alert">{error}</p>}
        <Button type="submit" variant={org ? "secondary" : "primary"} loading={busy}>{org ? "Save changes" : "Add organisation"}</Button>
      </form>

      {org && (
        <>
          <section aria-labelledby="ws-h" className="border-t border-line pt-5">
            <h3 id="ws-h" className="text-sm font-semibold">Water systems</h3>
            <p className="text-xs text-ink-muted">Its administrators see only the water systems linked here.</p>
            {!links.data ? <div className="mt-3 h-12 animate-pulse rounded-xl bg-surface-muted" /> : (
              <ul className="mt-2 space-y-1">
                {data.sites.map((s) => {
                  const on = links.data!.sites.includes(s.id);
                  return (
                    <li key={s.id}>
                      <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-2 hover:bg-surface-muted">
                        <input type="checkbox" className="size-4 accent-[var(--color-accent)]" checked={on} disabled={busy} onChange={() => void link(s.id, !on)} />
                        <span className="min-w-0 flex-1 truncate text-sm">{s.name} <span className="text-ink-muted">· {s.location}</span></span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section aria-labelledby="ad-h" className="border-t border-line pt-5">
            <h3 id="ad-h" className="text-sm font-semibold">Administrators</h3>
            <p className="text-xs text-ink-muted">People who administer this {KIND_LABEL[org.kind].toLowerCase()}. Add people in Users first.</p>
            {!links.data ? <div className="mt-3 h-12 animate-pulse rounded-xl bg-surface-muted" /> : (
              <>
                <ul className="mt-2 space-y-1">
                  {links.data.members.length === 0 && <li className="text-sm text-ink-subtle">No administrators yet.</li>}
                  {links.data.members.map((m) => (
                    <li key={m.user_id} className="flex min-h-11 items-center gap-3 rounded-xl px-2">
                      <UserRound className="size-4 text-ink-subtle" aria-hidden />
                      <span className="min-w-0 flex-1 truncate text-sm">{m.full_name}{m.account_status !== "active" && <span className="text-ink-muted"> · {m.account_status}</span>}</span>
                      <button type="button" disabled={busy} onClick={() => void member(m.user_id, false)} className="min-h-11 px-2 text-sm font-semibold text-crit hover:underline">Remove</button>
                    </li>
                  ))}
                </ul>
                <div className="mt-3 flex gap-2">
                  <label className="sr-only" htmlFor="add-admin">Add administrator</label>
                  <select id="add-admin" className={cn(field, "mt-0")} value={pick} onChange={(e) => setPick(e.target.value)}>
                    <option value="">Choose a person…</option>
                    {links.data.people.filter((p) => !memberIds.has(p.user_id)).map((p) => <option key={p.user_id} value={p.user_id}>{p.full_name}</option>)}
                  </select>
                  <Button variant="secondary" disabled={!pick || busy} onClick={() => { const u = pick; setPick(""); void member(u, true); }}>Add</Button>
                </div>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
