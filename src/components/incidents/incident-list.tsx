"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronRight, CircleCheck, Megaphone, OctagonAlert, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/eyebrow";
import { useShell } from "@/components/shell/shell-context";
import { useAdminScope } from "@/lib/auth/admin-scope";
import { useSession } from "@/lib/auth/session";
import { useWorkspacePreview } from "@/lib/auth/workspace-preview";
import { must, useLive } from "@/lib/comms/use-live";
import type { IncidentStatus, Outcome, Severity } from "@/lib/data/types";
import { formatSiteTime } from "@/lib/format";
import { OUTCOME_LABEL, SEVERITY, STATUS_LABEL, STATUS_TONE } from "@/lib/incidents";
import { getSupabase } from "@/lib/supabase/client";
import { cn } from "@/lib/cn";

interface Row {
  id: string;
  reference: string;
  title: string;
  severity: Severity;
  status: IncidentStatus;
  outcome: Outcome | null;
  detected_at: string;
  site: { name: string; timezone: string } | null;
}

/**
 * Every incident the person may see (the database decides by role and organisation link), open first. During View as
 * an organisation, only that organisation's linked water systems. The tab lives in the URL, so Back keeps context.
 */
export function IncidentList() {
  const session = useSession();
  const shell = useShell();
  const scope = useAdminScope();
  const { preview } = useWorkspacePreview();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tab = params.get("tab") === "closed" ? "closed" : "open";
  const orgId = scope.org?.id ?? null;
  const { data: rows, failed, reload } = useLive<Row[]>(null, ["incidents"], async () => {
    const db = getSupabase()!;
    let q = db.from("incidents").select("id, reference, title, severity, status, outcome, detected_at, site:sites(name, timezone)")
      .order("detected_at", { ascending: false }).limit(200);
    if (orgId) {
      const sites = must(await db.rpc("scope_sites", { p_org: orgId })) as { id: string }[];
      q = q.in("site_id", sites.map((x) => x.id));
    }
    return must(await q) as unknown as Row[];
  });

  const open = (rows ?? []).filter((r) => r.status !== "closed");
  const closed = (rows ?? []).filter((r) => r.status === "closed");
  const list = tab === "open" ? open : closed;
  const sites = new Set((rows ?? []).map((r) => r.site?.name)).size;
  const canReport = session.status === "signed_in" && session.memberships.length > 0 && !preview && !scope.readOnly;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>Operations</Eyebrow>
          <h1 className="type-h1 mt-2">Alerts &amp; incidents</h1>
        </div>
        {canReport && (
          <Button variant="secondary" onClick={shell.openReport}>
            <Megaphone className="size-4" aria-hidden />
            Report a problem
          </Button>
        )}
      </header>

      <div className="inline-flex rounded-full bg-surface-muted p-1" role="tablist" aria-label="Incidents">
        {(["open", "closed"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => router.replace(t === "open" ? pathname : `${pathname}?tab=closed`, { scroll: false })}
            className={cn("min-h-10 rounded-full px-5 text-sm font-medium", tab === t ? "bg-surface text-ink shadow-sm" : "text-ink-muted")}
          >
            {t === "open" ? `Open (${open.length})` : `Closed (${closed.length})`}
          </button>
        ))}
      </div>

      {failed && !rows ? (
        <p role="alert" className="rounded-2xl border border-line bg-surface p-5 text-sm text-ink-muted">
          Incidents could not be loaded. <button onClick={() => void reload()} className="font-semibold text-accent hover:underline">Try again</button>
        </p>
      ) : !rows ? (
        <div className="h-48 animate-pulse rounded-2xl bg-surface-muted" aria-label="Loading" />
      ) : list.length === 0 ? (
        <p className="flex items-center gap-2 rounded-2xl border border-line bg-surface p-5 text-sm text-ink-muted">
          <CircleCheck className="size-4 text-ok" aria-hidden />
          {tab === "open" ? "No open incidents. Water is flowing as expected." : "No closed incidents yet."}
        </p>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink-subtle">
                <th className="px-5 py-3 font-medium">Incident</th>
                {sites > 1 && <th className="hidden px-2 py-3 font-medium lg:table-cell">Water system</th>}
                <th className="hidden px-2 py-3 font-medium md:table-cell">Detected</th>
                <th className="hidden px-2 py-3 font-medium sm:table-cell">{tab === "open" ? "Priority" : "Outcome"}</th>
                <th className="px-2 py-3 font-medium">Status</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {list.map((r) => {
                const Icon = r.status === "closed" ? CircleCheck : r.severity === "needs_attention" ? OctagonAlert : TriangleAlert;
                const iconCls = r.status === "closed" ? "text-ink-subtle" : r.severity === "needs_attention" ? "text-crit" : "text-warn";
                return (
                  <tr key={r.id} className="relative border-b border-line last:border-0 hover:bg-surface-muted">
                    <td className="px-5 py-3">
                      <Link href={`/alerts/${r.reference.toLowerCase()}`} className="flex items-center gap-3 after:absolute after:inset-0">
                        <Icon className={cn("size-[18px] shrink-0", iconCls)} aria-label={r.status === "closed" ? "Closed" : SEVERITY[r.severity].label} />
                        <span className="min-w-0">
                          <span className="block font-medium">{r.title}</span>
                          <span className="block text-xs text-ink-muted md:hidden">{r.reference} · {r.site?.name} · {formatSiteTime(r.detected_at, r.site?.timezone ?? "Africa/Nairobi")}</span>
                          <span className="hidden text-xs text-ink-muted md:block">{r.reference}{sites > 1 ? "" : ` · ${r.site?.name ?? ""}`}</span>
                        </span>
                      </Link>
                    </td>
                    {sites > 1 && <td className="hidden px-2 py-3 text-ink-muted lg:table-cell">{r.site?.name}</td>}
                    <td className="hidden px-2 py-3 text-ink-muted md:table-cell">{formatSiteTime(r.detected_at, r.site?.timezone ?? "Africa/Nairobi")}</td>
                    <td className="hidden px-2 py-3 text-ink-muted sm:table-cell">
                      {tab === "open" ? SEVERITY[r.severity].label : r.outcome ? OUTCOME_LABEL[r.outcome] : "—"}
                    </td>
                    <td className="px-2 py-3"><Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge></td>
                    <td className="pr-4"><ChevronRight className="size-4 text-ink-subtle" aria-hidden /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
