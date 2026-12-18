import type { SimState } from "@/lib/sim/engine";
import { getSupabase } from "@/lib/supabase/client";

/*
 * The simulation page drives the demonstration water system (owner's request, 18 Dec 2026): when a signed-in
 * committee member or administrator presses a button, the same change reaches the demonstration site through
 * `demo_simulate`, so its dashboards show the pump and water, and a fault (pump, leak, solar failure, low river) opens a real incident whose alerts go to the
 * administrators and the committee through the one notification engine. Visitors who are not signed in never write
 * anything: for them the page stays a simulation on its own. Only simulated sites accept these inputs (database check).
 */

export type LinkScenario = "pump_on" | "pump_off" | "pump_fault" | "pipeline_leak" | "solar_fault" | "source_low" | "recovery";

const FAULTS = [
  ["pump_fault", (s: SimState) => s.pumpFault],
  ["pipeline_leak", (s: SimState) => s.leak],
  ["solar_fault", (s: SimState) => !s.solarOk],
  ["source_low", (s: SimState) => s.sourcePct < s.config.minSourcePct],
] as const;

/** What a button press means for the demonstration system, from the page's state before and after it. */
export function linkScenarios(before: SimState, after: SimState): LinkScenario[] {
  const started = FAULTS.find(([, on]) => on(after) && !on(before));
  if (started) return [started[0]];
  const anyAfter = FAULTS.some(([, on]) => on(after));
  const cleared = FAULTS.some(([, on]) => on(before) && !on(after));
  if (cleared && !anyAfter) return ["recovery", after.pumpRunning ? "pump_on" : "pump_off"];
  if (anyAfter) return [];
  if (after.pumpRunning !== before.pumpRunning) return [after.pumpRunning ? "pump_on" : "pump_off"];
  return [];
}

let site: { id: string; name: string } | null | undefined;
let refused = false;
let chain: Promise<unknown> = Promise.resolve();

/** The demonstration site the signed-in person may drive, or null (not signed in, or no simulated site). */
export async function linkedSite(): Promise<{ id: string; name: string } | null> {
  if (site !== undefined) return site;
  const db = getSupabase();
  if (!db) return (site = null);
  const { data: auth } = await db.auth.getSession();
  if (!auth.session) return null; // not cached: the person may sign in later
  const { data } = await db.from("sites").select("id, name").eq("is_simulated", true).order("name").limit(1);
  site = data?.[0] ?? null;
  return site;
}

/** Sends the scenarios in order; never throws, so the page keeps working whatever the database says. */
export function linkToSystem(scenarios: LinkScenario[]): void {
  if (scenarios.length === 0 || refused) return;
  chain = chain.then(async () => {
    try {
      const target = await linkedSite();
      const db = getSupabase();
      if (!target || !db) return;
      for (const p_scenario of scenarios) {
        const { data, error } = await db.rpc("demo_simulate", { p_site: target.id, p_scenario });
        const answer = data as { ok?: boolean; error?: string } | null;
        if (error || !answer?.ok) {
          if (answer?.error === "not_authorised") refused = true;
          return;
        }
      }
    } catch {
      /* the page simulation carries on */
    }
  });
}
