import { Droplets, Sun, Waves, Warehouse, Zap, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

const ORDER = ["intake_pump", "pipeline", "storage_tank"] as const;
const ICON: Record<string, LucideIcon> = { intake_pump: Zap, pipeline: Waves, storage_tank: Warehouse, solar_power: Sun };
const WORD: Record<string, string> = { intake_pump: "Pump", pipeline: "Pipeline", storage_tank: "Storage", solar_power: "Solar" };

/**
 * The water system's own assets in flow order (pump → pipeline → storage), the affected one marked. A schematic of
 * records, not a survey: it never claims where a pipe runs on the ground.
 */
export function SiteSchematic({ assets, affectedId, active, pumpOn }: {
  assets: { id: string; kind: string; name: string }[]; affectedId: string | null; active: boolean; pumpOn: boolean | null;
}) {
  const chain = ORDER.map((k) => assets.find((a) => a.kind === k)).filter((a): a is NonNullable<typeof a> => !!a);
  if (!chain.length) return <p className="text-sm text-ink-muted">No infrastructure is recorded for this water system yet.</p>;
  return (
    <div>
      <ol className="flex items-stretch gap-0" aria-label="Water system layout">
        {chain.map((a, idx) => {
          const hit = active && a.id === affectedId;
          const Icon = ICON[a.kind] ?? Droplets;
          const pipe = a.kind === "pipeline";
          return (
            <li key={a.id} className={cn("flex min-w-0 items-center", pipe ? "flex-[1.6]" : "flex-1")}>
              {idx > 0 && <span aria-hidden className={cn("h-1 w-3 shrink-0 rounded-full sm:w-5", active && chain[idx - 1].id === affectedId ? "bg-crit" : "bg-as-teal")} />}
              <div className={cn("flex min-w-0 flex-1 flex-col items-center gap-1.5 rounded-2xl border p-3 text-center",
                hit ? "border-crit/40 bg-crit-soft" : "border-line bg-surface-muted/60")}>
                {pipe ? (
                  <span aria-hidden className="flex h-9 w-full items-center">
                    <span className={cn("h-1.5 w-full rounded-full", hit ? "bg-[repeating-linear-gradient(90deg,var(--color-crit)_0_10px,transparent_10px_16px)]" : "bg-as-teal")} />
                  </span>
                ) : (
                  <span className={cn("grid size-9 place-items-center rounded-full", hit ? "bg-crit text-white" : "bg-info-soft text-accent")}>
                    <Icon className="size-5" aria-hidden />
                  </span>
                )}
                <span className="line-clamp-2 text-xs font-semibold text-ink">{a.name}</span>
                <span className={cn("text-[11px] font-medium", hit ? "text-crit" : "text-ink-subtle")}>
                  {hit ? (pipe ? "Leak suspected here" : "Affected") : a.kind === "intake_pump" && pumpOn != null ? (pumpOn ? "Pump running" : "Pump off") : WORD[a.kind]}
                </span>
              </div>
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-xs text-ink-subtle">Layout from the infrastructure records, not a surveyed route.</p>
    </div>
  );
}
