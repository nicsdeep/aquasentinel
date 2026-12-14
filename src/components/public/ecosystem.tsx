"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { ChevronRight, CircleCheck, Clock, MonitorPlay } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { AUDIENCES, PLATFORM, PROBLEM_LINE, SOLUTION_LINE, STAGES, STATUS_LABEL, type CapabilityStatus } from "@/lib/site/ecosystem";
import { cn } from "@/lib/cn";
import { siteContainer } from "./layout";
import { Eyebrow } from "./page-kit";

/*
 * "One connected platform" (Option D3 "Engineering section", owner's choice 14 Dec 2026): a fine-line hydraulic
 * elevation of the water journey from the River Athi to households and farms, with AquaSentinel as the digital
 * monitoring layer. Water = solid line; data = dashed cyan line. Technical detail and
 * the honest status of each capability appear only for the point the visitor selects.
 */

type Sel = string | null; // a stage id, "platform", or nothing selected

const STATUS_STYLE: Record<CapabilityStatus, { icon: typeof CircleCheck; cls: string }> = {
  live: { icon: CircleCheck, cls: "bg-ok-soft text-ok" },
  simulated: { icon: MonitorPlay, cls: "bg-info-soft text-info" },
  planned: { icon: Clock, cls: "bg-off-soft text-off" },
};

function StatusBadge({ status }: { status: CapabilityStatus }) {
  const { icon: Icon, cls } = STATUS_STYLE[status];
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[12px] font-semibold leading-none", cls)}>
      <Icon className="size-3.5" aria-hidden />
      {STATUS_LABEL[status]}
    </span>
  );
}

/** Water: a solid line with water moving along it (still for reduced motion). */
function WaterPath({ d, width = 5, color = "var(--color-lp-blue)" }: { d: string; width?: number; color?: string }) {
  return (
    <>
      <path d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" />
      <path d={d} fill="none" stroke="#ffffff" strokeOpacity={0.75} strokeWidth={width / 2.5} strokeLinecap="round" strokeDasharray="4 28" className="sim-flow" style={{ animationDuration: "1.6s" }} />
    </>
  );
}

function DataPath({ d, opacity = 1 }: { d: string; opacity?: number }) {
  return <path d={d} fill="none" stroke="var(--color-lp-cyan)" strokeWidth={2} strokeDasharray="6 6" strokeOpacity={opacity} vectorEffect="non-scaling-stroke" />;
}

function Key() {
  return (
    <p className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-lp-body">
      <span className="inline-flex items-center gap-2"><span className="h-[3px] w-6 rounded-full bg-lp-blue" aria-hidden /> Water</span>
      <span className="inline-flex items-center gap-2"><span className="w-6 border-t-2 border-dashed border-lp-cyan" aria-hidden /> Data to AquaSentinel</span>
      <span>Select any point for details</span>
    </p>
  );
}

/** The one place where technical detail and status appear. */
function Caption({ sel, withPhoto = false }: { sel: Sel; withPhoto?: boolean }) {
  const stage = STAGES.find((s) => s.id === sel);
  const platform = sel === "platform";
  return (
    <div aria-live="polite" className="mt-6 min-h-[7.5rem] border-t border-lp-ink/10 pt-5">
      {!stage && !platform && <p className="text-[15px] text-lp-body">Select a point on the journey to see what AquaSentinel does there.</p>}
      {(stage || platform) && (
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
          {withPhoto && stage?.photo && (
            <div className="relative aspect-[4/3] w-full shrink-0 overflow-hidden rounded sm:w-52">
              <Image src={stage.photo.src} alt={stage.photo.alt} fill sizes="208px" className="object-cover" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-bold uppercase tracking-[0.16em] text-lp-blue">{stage ? stage.title : "AquaSentinel"}</p>
            <p className="mt-1 max-w-[62ch] text-[17px] leading-snug text-lp-ink">
              {stage ? stage.role : "The digital layer: it collects readings from every point, raises alerts and keeps the maintenance record."}
            </p>
            <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
              {(stage ? stage.capabilities : PLATFORM).map((c) => (
                <li key={c.label} className="inline-flex items-center gap-2 text-[14px] text-lp-body">
                  {c.label} <StatusBadge status={c.status} />
                </li>
              ))}
            </ul>
            <p className="mt-2 flex flex-wrap items-center gap-x-4 text-[12px] text-lp-body">
              {stage?.photo && <span>Photo: {stage.photo.caption}{stage.photo.credit ? ` (${stage.photo.credit.replace("Photo: ", "")})` : ""}</span>}
              {(stage?.capabilities ?? PLATFORM).some((c) => c.status === "simulated") && (
                <Link href="/demo/water-flow" className="inline-flex min-h-11 items-center gap-1 text-[14px] font-medium text-lp-blue hover:underline">
                  See it in the simulation <ChevronRight className="size-4" aria-hidden />
                </Link>
              )}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function Benefits() {
  return (
    <p className="mt-4 text-[15px] leading-relaxed text-lp-body">
      {AUDIENCES.map((a, i) => (
        <span key={a.title}>
          {i > 0 && <span className="mx-2 text-lp-ink/30" aria-hidden>·</span>}
          <strong className="font-semibold text-lp-ink">{a.title}</strong> {a.status === "planned" ? "will get" : "get"} {a.text}
          {a.status === "planned" && " (planned)"}
        </span>
      ))}
    </p>
  );
}

const D3_POINTS: Record<string, { label: [number, number]; sensor?: [number, number]; planned?: boolean }> = {
  source: { label: [85, 432], sensor: [118, 398] },
  pumping: { label: [285, 432], sensor: [312, 330] },
  storage: { label: [520, 432], sensor: [520, 128] },
  distribution: { label: [760, 432], sensor: [760, 350] },
  metering: { label: [930, 432], sensor: [930, 348] },
  customers: { label: [1105, 432], sensor: [1075, 312], planned: true },
};

function EngineeringSection({ sel, setSel }: { sel: Sel; setSel: (s: Sel) => void }) {
  const toggle = (id: string) => setSel(sel === id ? null : id);
  const ink = "var(--color-lp-ink)";
  const on = (id: string) => sel === id;
  return (
    <>
      <p className="mb-2 text-[13px] text-lp-body md:hidden">Swipe sideways to follow the water.</p>
      <div className="-mx-5 overflow-x-auto px-5 md:mx-0 md:px-0">
        <div className="relative aspect-[1200/460] min-w-[820px]">
          <svg viewBox="0 0 1200 460" className="absolute inset-0 size-full" aria-hidden>
            {/* AquaSentinel baseline */}
            <DataPath d="M200,44 L1190,44" />
            {/* terrain */}
            <path d="M0,396 L170,396 C215,396 250,378 300,370 L440,328 C470,320 540,320 570,330 L700,370 L1200,370 L1200,460 L0,460 Z" fill="var(--color-lp-band)" />
            <path d="M170,396 C215,396 250,378 300,370 L440,328 C470,320 540,320 570,330 L700,370 L1200,370" fill="none" stroke={ink} strokeOpacity={0.35} strokeWidth={1.5} />
            {/* river */}
            <rect x={0} y={398} width={175} height={62} fill="var(--color-lp-pill)" />
            <path d="M0,402 C30,396 60,408 90,402 S150,396 175,402" fill="none" stroke="var(--color-lp-blue)" strokeWidth={2} className="sim-wave" />
            {/* solar array + pump house */}
            <path d="M205,318 L265,300 L272,312 L212,330 Z" fill="var(--color-lp-pill)" stroke={ink} strokeOpacity={0.6} strokeWidth={1.5} />
            <path d="M230,326 L230,384 M258,318 L258,378" stroke={ink} strokeOpacity={0.5} strokeWidth={1.5} />
            <path d="M285,368 L285,336 L310,318 L335,336 L335,362" fill="#fff" stroke={on("pumping") ? "var(--color-lp-blue)" : ink} strokeOpacity={on("pumping") ? 1 : 0.6} strokeWidth={1.5} />
            {/* tank on stand */}
            <path d="M482,200 L476,324 M558,200 L564,324 M480,240 L562,286 M562,240 L480,286" stroke={ink} strokeOpacity={0.45} strokeWidth={1.5} />
            <rect x={470} y={120} width={100} height={80} rx={6} fill="#fff" stroke={on("storage") ? "var(--color-lp-blue)" : ink} strokeOpacity={on("storage") ? 1 : 0.6} strokeWidth={1.5} />
            <rect x={471.5} y={152} width={97} height={46.5} rx={4} fill="var(--color-lp-blue)" fillOpacity={0.75} />
            {/* water: intake → pump → rising main → tank → distribution → meter → homes */}
            <WaterPath d="M140,404 C200,404 250,372 300,362" width={4} />
            <WaterPath d="M335,354 C380,346 420,334 452,326 L452,108 L520,108 L520,120" width={4} />
            <WaterPath d="M540,200 L540,330 C600,340 650,358 700,364 L1052,364" width={4} />
            {/* valve, meter, homes, farm */}
            <path d="M748,356 L772,372 L772,356 L748,372 Z" fill="#fff" stroke={on("distribution") ? "var(--color-lp-blue)" : ink} strokeOpacity={on("distribution") ? 1 : 0.6} strokeWidth={1.5} />
            <circle cx={930} cy={364} r={13} fill="#fff" stroke={on("metering") ? "var(--color-lp-blue)" : ink} strokeOpacity={on("metering") ? 1 : 0.6} strokeWidth={1.5} />
            <path d="M930,364 L937,357" stroke={ink} strokeWidth={1.5} />
            <path d="M1040,370 L1040,338 L1062,318 L1084,338 L1084,370 M1094,370 L1094,342 L1112,326 L1130,342 L1130,370" fill="none" stroke={on("customers") ? "var(--color-lp-blue)" : ink} strokeOpacity={on("customers") ? 1 : 0.6} strokeWidth={1.5} />
            <path d="M1145,370 L1145,356 M1157,370 L1157,352 M1169,370 L1169,356 M1181,370 L1181,352" stroke="#3f8f4f" strokeWidth={2} strokeLinecap="round" />
            {/* sensors and telemetry */}
            {STAGES.map((s) => {
              const p = D3_POINTS[s.id];
              if (!p.sensor) return null;
              const [x, y] = p.sensor;
              return (
                <g key={s.id}>
                  <line x1={x} y1={y - 8} x2={x} y2={44} stroke="var(--color-lp-cyan)" strokeWidth={1.5} strokeDasharray="3 5" strokeOpacity={p.planned ? 0.4 : 1} />
                  <circle cx={x} cy={y} r={on(s.id) ? 8 : 6} fill={p.planned ? "#fff" : "var(--color-lp-cyan)"} stroke={p.planned ? "var(--color-lp-cyan)" : "#fff"} strokeWidth={2} />
                </g>
              );
            })}
          </svg>
          <button onClick={() => setSel(sel === "platform" ? null : "platform")} aria-pressed={sel === "platform"} aria-label="AquaSentinel monitoring layer" className="absolute left-0 top-[9.5%] flex min-h-11 -translate-y-1/2 items-center gap-2 rounded">
            <Logo height={28} />
          </button>
          {STAGES.map((s) => {
            const [x, y] = D3_POINTS[s.id].label;
            return (
              <button
                key={s.id}
                onClick={() => toggle(s.id)}
                aria-pressed={on(s.id)}
                className={cn("absolute min-h-11 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap px-2 text-[14px] font-semibold underline-offset-4", on(s.id) ? "text-lp-blue underline decoration-2" : "text-lp-ink hover:text-lp-blue")}
                style={{ left: `${(x / 1200) * 100}%`, top: `${(y / 460) * 100}%` }}
              >
                {s.title}
              </button>
            );
          })}
        </div>
      </div>
      <Caption sel={sel} withPhoto />
    </>
  );
}

export function Ecosystem() {
  const [sel, setSel] = useState<Sel>(null);
  return (
    <section id="ecosystem" aria-labelledby="ecosystem-title" className="scroll-mt-24 bg-white">
      <div className={cn(siteContainer, "py-12 md:py-16")}>
        <div className="max-w-[820px]">
          <Eyebrow>From source to consumer</Eyebrow>
          <h2 id="ecosystem-title" className="lp-heading mt-3 text-[clamp(34px,3.6vw,54px)] leading-[1.02] text-lp-ink">One connected platform</h2>
          <p className="mt-3 text-[clamp(16px,1.15vw,18px)] leading-relaxed text-lp-body">{PROBLEM_LINE} {SOLUTION_LINE}</p>
        </div>
        <div className="mb-6 mt-5">
          <Key />
        </div>
        <EngineeringSection sel={sel} setSel={setSel} />
        <Benefits />
        <p className="mt-4 text-[12px] text-lp-body">
          Photos show existing water systems for illustration; they are not AquaSentinel installations. AquaSentinel never switches pumps.
        </p>
      </div>
    </section>
  );
}
