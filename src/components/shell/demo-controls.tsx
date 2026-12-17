"use client";

import { useState } from "react";
import { Droplets, Gauge, Warehouse, Waves } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { getSupabase } from "@/lib/supabase/client";

/**
 * Demonstration input (water committee only). Sends readings from the virtual unit through the same validation
 * and rules as a field device, so the full loop can be shown live in minutes.
 */
export function DemoControls({ siteId, onDone }: { siteId: string; onDone: () => void }) {
  const { notify } = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  async function run(scenario: "pump_fault" | "pipeline_leak" | "tank_full" | "recovery") {
    setBusy(scenario);
    const { data, error } = await getSupabase()!.rpc("demo_simulate", { p_site: siteId, p_scenario: scenario });
    setBusy(null);
    if (error || !data?.ok) {
      notify("error", data?.error === "not_authorised" ? "Only the water committee can use demonstration input." : "Could not send the demonstration input.");
      return;
    }
    onDone();
    notify(
      "success",
      scenario === "pump_fault"
        ? "Pump fault sent: 12 minutes of 'pump on, no flow'. Watch the alert and SMS arrive."
        : scenario === "pipeline_leak"
          ? "Pipeline leak sent: water pumped in no longer reaches storage. Watch the alert and the protective pump stop."
          : scenario === "tank_full"
            ? "Tank at 96%: AquaSentinel asks the controller to stop the pump. Farmers are told in the app and by SMS once it confirms."
            : "Flow restored. The system will verify recovery from the readings.",
    );
  }

  return (
    <Card className="rounded-none border-0 shadow-none">
      <CardHeader title="Demonstration controls" description="Plays a fault or a repair through MU-01, using the same validation and rules as a field sensor." />
      <div className="grid gap-2 p-5">
        <Button variant="dark" onClick={() => run("pump_fault")} loading={busy === "pump_fault"} disabled={busy !== null}>
          <Gauge className="size-4" aria-hidden />
          Trigger pump fault
        </Button>
        <Button variant="dark" onClick={() => run("pipeline_leak")} loading={busy === "pipeline_leak"} disabled={busy !== null}>
          <Droplets className="size-4" aria-hidden />
          Simulate pipeline leak
        </Button>
        <Button variant="dark" onClick={() => run("tank_full")} loading={busy === "tank_full"} disabled={busy !== null}>
          <Warehouse className="size-4" aria-hidden />
          Simulate tank full
        </Button>
        <Button variant="secondary" onClick={() => run("recovery")} loading={busy === "recovery"} disabled={busy !== null}>
          <Waves className="size-4" aria-hidden />
          Restore flow
        </Button>
      </div>
    </Card>
  );
}
