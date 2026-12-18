"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";

/**
 * Loads data for one site (or, with siteId null, for a wider scope the database already limits by RLS) and reloads it
 * when any of the given tables changes (Supabase Realtime), with a slow poll only as a safety net. Never needs a reload.
 * `refreshKey` reloads when what the loader depends on changes (e.g. the water systems in scope).
 */
/**
 * Readings arrive in batches of about eight metrics; screens only need to know that a batch arrived, so they follow one
 * metric that every monitoring unit reports with each batch (the pump state). This keeps Realtime well under its
 * messages-per-second limit during a burst. Row access is still decided by RLS; the reload reads the whole batch.
 */
export const READINGS_FILTER = "metric=eq.pump_running";

/**
 * Runs `run` as soon as a change arrives and once more a few seconds after the last change. Changes that arrive within
 * `gapMs` of each other (one database transaction sends several messages at once) share one run, and a run never
 * overlaps the previous one: changes during a run queue exactly one more. Realtime drops messages when a burst exceeds
 * the project's per-second limit, so the catch-up read finds the final state even when the last messages never arrive.
 */
export function liveScheduler(run: () => void | Promise<unknown>, gapMs = 40, catchUpMs = 5000) {
  let quick: ReturnType<typeof setTimeout> | null = null;
  let later: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  let again = false;
  let stopped = false;
  const go = async () => {
    quick = null;
    if (stopped) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      await run();
    } finally {
      running = false;
      if (again && !stopped) {
        again = false;
        void go();
      }
    }
  };
  return {
    schedule(catchUp = true) {
      if (!quick) quick = setTimeout(go, gapMs);
      if (!catchUp) return;
      if (later) clearTimeout(later);
      later = setTimeout(go, catchUpMs);
    },
    cancel() {
      stopped = true;
      if (quick) clearTimeout(quick);
      if (later) clearTimeout(later);
    },
  };
}

export function useLive<T>(siteId: string | null, tables: string[], loader: () => Promise<T>, refreshKey = "") {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const run = useRef(loader);
  useEffect(() => {
    run.current = loader;
  });
  const reload = useCallback(async () => {
    try {
      setData(await run.current());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  const key = tables.join(",");
  // Two sections of one screen may watch the same table; each needs its own channel (Supabase reuses a channel by name).
  const instance = useId();

  useEffect(() => {
    const db = getSupabase()!;
    const live = liveScheduler(reload);
    const schedule = () => live.schedule();
    live.schedule(false);
    const channel = db.channel(`live-${siteId ?? "scope"}-${key}-${instance}`);
    for (const table of key.split(",")) {
      const filter = table === "readings" ? READINGS_FILTER
        : !siteId || table === "notification_templates" ? undefined : `site_id=eq.${siteId}`;
      channel.on("postgres_changes", { event: "*", schema: "public", table, ...(filter ? { filter } : {}) }, schedule);
    }
    channel.subscribe();
    const poll = setInterval(() => live.schedule(false), 60_000);
    return () => {
      live.cancel();
      clearInterval(poll);
      db.removeChannel(channel);
    };
  }, [siteId, key, instance, reload, refreshKey]);

  return { data, failed, reload };
}

/** Throws on a Supabase error so useLive shows the failure instead of empty data. */
export function must<T>(result: { data: T | null; error: unknown }): T {
  if (result.error) throw result.error;
  return (result.data ?? ([] as unknown)) as T;
}
