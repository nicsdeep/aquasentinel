import { describe, expect, it } from "vitest";
import {
  evidenceText, flowSeries, incidentHeadline, litresPerMinute, percentChange, responseStages, timelineLabel, type IncidentPageData,
} from "@/lib/incidents";

const base = (over: Partial<IncidentPageData["incident"]> = {}): Pick<IncidentPageData, "incident" | "controls" | "timeline" | "notifications" | "rule"> => ({
  incident: {
    id: "i", reference: "AS-0001", title: "Suspected pipeline leak", severity: "needs_attention", status: "open",
    evidence: { kind: "flow_imbalance", value: 9.6, unit: "m³/h", minutes: 10 }, detected_at: "2026-12-17T12:00:00Z",
    acknowledged_at: null, assigned_at: null, recovered_at: null, recovery_method: null, closed_at: null, outcome: null,
    diagnosis: null, diagnosis_status: null, action_taken: null, repair_cost_kes: null, close_reason: null, is_simulated: true,
    assigned_to: null, assignee: null, ...over,
  },
  rule: { condition: "flow_imbalance", metric: "outlet_flow", threshold: 3, sustain_minutes: 10, suspected_cause: null, recommended_action: null, explanation: null },
  controls: [],
  timeline: [],
  notifications: null,
});

describe("incident page helpers", () => {
  it("converts m³/h to litres per minute", () => {
    expect(litresPerMinute(12)).toBe(200);
    expect(litresPerMinute(0)).toBe(0);
  });

  it("gives a change against the baseline only when there is one", () => {
    expect(percentChange(1.2, 3.75)).toBe(-68);
    expect(percentChange(1.2, null)).toBeNull();
    expect(percentChange(undefined, 3)).toBeNull();
    expect(percentChange(1, 0)).toBeNull();
  });

  it("pairs inlet and outlet by time, in L/min, ignoring other metrics", () => {
    const s = flowSeries([
      { at: "2026-12-17T12:05:00Z", metric: "flow_rate", value: 12 },
      { at: "2026-12-17T12:00:00Z", metric: "outlet_flow", value: 3 },
      { at: "2026-12-17T12:00:00Z", metric: "flow_rate", value: 12 },
      { at: "2026-12-17T12:00:00Z", metric: "pressure", value: 1.2 },
    ]);
    expect(s).toHaveLength(2);
    expect(s[0]).toMatchObject({ inlet: 200, outlet: 50 });
    expect(s[1]).toMatchObject({ inlet: 200, outlet: null });
  });

  it("never shows a stage as done without a recorded fact", () => {
    const st = responseStages(base());
    expect(st.map((s) => s.key)).toEqual(["detected", "alerted", "assigned", "repair", "restored", "resolved"]);
    expect(st.filter((s) => s.state === "done").map((s) => s.key)).toEqual(["detected"]);
    expect(st.find((s) => s.state === "current")?.key).toBe("alerted");
  });

  it("shows the pump stage only when a stop was requested, and done only when the controller confirmed it", () => {
    const control = { id: "c", action: "stop_pump" as const, origin: "protective" as const, channel: "system", controller: "simulated" as const,
      reason: null, requested_at: "2026-12-17T12:00:05Z", result_note: null, requested_by: null };
    const waiting = responseStages({ ...base(), controls: [{ ...control, status: "awaiting_controller", confirmed_at: null }] });
    expect(waiting.find((s) => s.key === "pump")).toMatchObject({ at: null, note: "Awaiting controller" });
    const done = responseStages({ ...base(), controls: [{ ...control, status: "confirmed", confirmed_at: "2026-12-17T12:01:00Z" }] });
    expect(done.find((s) => s.key === "pump")).toMatchObject({ state: "done", at: "2026-12-17T12:01:00Z" });
  });

  it("marks stages that never happened on a closed incident as not needed", () => {
    const st = responseStages(base({ status: "closed", closed_at: "2026-12-17T13:00:00Z", outcome: "false_alarm" }));
    expect(st.find((s) => s.key === "assigned")?.state).toBe("skipped");
    expect(st.find((s) => s.key === "resolved")?.state).toBe("done");
  });

  it("states the leak in words at each step", () => {
    expect(incidentHeadline(base()).label).toBe("Leak suspected");
    expect(incidentHeadline(base({ status: "assigned" })).label).toBe("Leak repair in progress");
    expect(incidentHeadline(base({ status: "assigned", action_taken: "Joint replaced" })).label).toBe("Repair recorded");
    expect(incidentHeadline(base({ status: "recovered" })).label).toBe("Water restored");
    expect(incidentHeadline(base({ status: "closed", outcome: "fault_repaired" }))).toEqual({ label: "Resolved", line: "Fault repaired" });
  });

  it("describes the leak evidence and the controller steps honestly", () => {
    expect(evidenceText({ kind: "flow_imbalance", value: 9.6, unit: "m³/h", minutes: 10 })).toBe("Water pumped in but not reaching storage: up to 9.6 m³/h for 10 min.");
    expect(timelineLabel("control_requested", { action: "stop_pump", origin: "protective" })).toBe("Pump stop requested automatically (protective)");
    expect(timelineLabel("control_confirmed", { action: "stop_pump", controller: "simulated" })).toBe("Local controller confirmed: pump stopped (simulated controller)");
    expect(timelineLabel("control_confirmed", { action: "start_pump", controller: "field" })).toBe("Local controller confirmed: pump started");
  });
});
