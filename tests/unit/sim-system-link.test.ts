import { describe, expect, it } from "vitest";
import { applyAction } from "@/lib/sim/actions";
import { initialState } from "@/lib/sim/engine";
import { linkScenarios } from "@/lib/sim/system-link";
import type { Shared, SimAction } from "@/lib/sim/actions";

const start = (): Shared => ({ state: initialState(), speed: 60 });
const press = (shared: Shared, a: SimAction) => {
  const next = applyAction(shared, a);
  return { next, scenarios: linkScenarios(shared.state, next.state) };
};

describe("simulation → demonstration system link", () => {
  it("pump on and off reach the system", () => {
    const on = press(start(), { kind: "setPump", on: true });
    expect(on.scenarios).toEqual(["pump_on"]);
    expect(press(on.next, { kind: "setPump", on: false }).scenarios).toEqual(["pump_off"]);
  });

  it("a pump fault and a leak open incidents; clearing them restores", () => {
    const on = press(start(), { kind: "setPump", on: true }).next;
    const fault = press(on, { kind: "pumpFault" });
    expect(fault.scenarios).toEqual(["pump_fault"]);
    const cleared = press(fault.next, { kind: "clearFault" });
    expect(cleared.scenarios[0]).toBe("recovery");
    const leak = press(on, { kind: "startLeak" });
    expect(leak.scenarios).toEqual(["pipeline_leak"]);
    expect(press(leak.next, { kind: "repairLeak" }).scenarios).toEqual(["recovery", "pump_on"]);
  });

  it("a solar failure and a low river open incidents; restoring them recovers", () => {
    const on = press(start(), { kind: "setPump", on: true }).next;
    const solar = press(on, { kind: "failSolar" });
    expect(solar.scenarios).toEqual(["solar_fault"]);
    expect(press(solar.next, { kind: "restoreSolar" }).scenarios).toEqual(["recovery", "pump_on"]);
    const river = press(on, { kind: "setSourceLow", low: true });
    expect(river.scenarios).toEqual(["source_low"]);
    expect(press(river.next, { kind: "setSourceLow", low: false }).scenarios).toEqual(["recovery", "pump_on"]);
  });

  it("presses that change nothing on site send nothing", () => {
    expect(press(start(), { kind: "setSpeed", speed: 300 }).scenarios).toEqual([]);
    expect(press(start(), { kind: "setConsumption", on: true }).scenarios).toEqual([]);
  });
});
