"use client";

import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { flowSeries, type IncidentPageData } from "@/lib/incidents";

/** SVG cannot read CSS variables reliably; these mirror the water theme and status tokens (as-teal, crit). */
const INLET = "#00afce";
const OUTLET = "#c81e1e";

/** Water pumped in against water arriving at storage (L/min), with the moment of detection marked. */
export function FlowChart({ series, detectedAt, timezone }: { series: IncidentPageData["series"]; detectedAt: string; timezone: string }) {
  const data = flowSeries(series);
  const time = (t: number) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: timezone }).format(t);
  if (data.length < 2) return <p className="text-sm text-ink-muted">Not enough readings in this period to draw the flow.</p>;
  const hasOutlet = data.some((d) => d.outlet != null);
  return (
    <figure>
      <div className="h-56" role="img" aria-label="Flow rate over time: water pumped in and water arriving at storage, in litres per minute">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 12, right: 8, left: -12, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="#dce8e6" />
            <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={time} tick={{ fontSize: 12, fill: "#5b6b7c" }} minTickGap={36} />
            <YAxis tick={{ fontSize: 12, fill: "#5b6b7c" }} width={48} />
            <Tooltip labelFormatter={(t) => time(Number(t))} formatter={(v, name) => [`${v} L/min`, name]} />
            <ReferenceLine x={Date.parse(detectedAt)} stroke={OUTLET} strokeDasharray="4 3" label={{ value: "Detected", position: "insideTopRight", fill: OUTLET, fontSize: 12 }} />
            <Line type="monotone" dataKey="inlet" name="Pumped in" stroke={INLET} strokeWidth={2.5} dot={false} isAnimationActive={false} connectNulls />
            {hasOutlet && <Line type="monotone" dataKey="outlet" name="Arriving at storage" stroke={OUTLET} strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />}
            <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="mt-1 text-xs text-ink-subtle">Readings from the monitoring unit, every 5 minutes. Times in {timezone.replace("_", " ")}.</figcaption>
    </figure>
  );
}
