"use client";

import type { LucideIcon } from "lucide-react";
import { TONE_CLASSES } from "@/lib/status";
import type { DeliveryState } from "@/lib/comms/messages";
import { cn } from "@/lib/cn";

/** Shared pieces of the Communications tabs: loading, empty and error states, status pills, times. */
export const field = "block min-h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm";

export function Loading() {
  return <div className="h-64 animate-pulse rounded-2xl bg-surface-muted" aria-label="Loading" />;
}

export function Failed({ what }: { what: string }) {
  return (
    <p className="rounded-xl bg-crit-soft p-4 font-medium text-crit" role="alert">
      Could not load {what}. Check your connection; it will try again automatically.
    </p>
  );
}

export function Empty({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-line bg-surface px-6 py-12 text-center">
      <span className="grid size-12 place-items-center rounded-2xl bg-info-soft text-accent" aria-hidden>
        <Icon className="size-6" />
      </span>
      <p className="max-w-sm text-sm text-ink-muted">{text}</p>
    </div>
  );
}

export function StatePill({ state }: { state: DeliveryState }) {
  const Icon = state.icon;
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", TONE_CLASSES[state.tone])}>
      <Icon className="size-3.5" aria-hidden /> {state.label}
    </span>
  );
}

export function when(iso: string) {
  return new Date(iso).toLocaleString("en-KE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Nairobi" });
}
